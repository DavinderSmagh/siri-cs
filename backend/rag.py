"""Local document retrieval using ChromaDB and sentence-transformer embeddings."""

import os
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import chromadb
from dotenv import load_dotenv
from sentence_transformers import SentenceTransformer

load_dotenv()

PROJECT_ROOT = Path(__file__).resolve().parents[1]
COLLECTION_NAME = "supportvoice_knowledge"
EMBEDDING_MODEL = "all-MiniLM-L6-v2"
MIN_SIMILARITY = 0.35


@dataclass(frozen=True)
class KnowledgeChunk:
    source: str
    content: str
    similarity: float


@lru_cache(maxsize=1)
def get_collection():
    persist_directory = Path(
        os.getenv("CHROMA_PERSIST_DIRECTORY", str(PROJECT_ROOT / "chroma_db"))
    )
    client = chromadb.PersistentClient(path=str(persist_directory))
    return client.get_or_create_collection(
        name=COLLECTION_NAME,
        metadata={"hnsw:space": "cosine"},
    )


@lru_cache(maxsize=1)
def get_embedding_model() -> SentenceTransformer:
    return SentenceTransformer(EMBEDDING_MODEL)


def retrieve_knowledge(question: str, top_k: int = 4) -> list[KnowledgeChunk]:
    """Return the most similar knowledge chunks above the relevance threshold."""
    collection = get_collection()
    collection_size = collection.count()
    if collection_size == 0:
        return []

    model = get_embedding_model()
    query_embedding = model.encode(
        [question],
        normalize_embeddings=True,
        show_progress_bar=False,
    )[0].tolist()
    result = collection.query(
        query_embeddings=[query_embedding],
        n_results=min(top_k, collection_size),
        include=["documents", "metadatas", "distances"],
    )

    documents = result["documents"][0]
    metadatas = result["metadatas"][0]
    distances = result["distances"][0]
    chunks = []
    for document, metadata, distance in zip(documents, metadatas, distances):
        similarity = 1 - float(distance)
        if similarity >= MIN_SIMILARITY:
            chunks.append(
                KnowledgeChunk(
                    source=(metadata or {}).get("source", "knowledge"),
                    content=document,
                    similarity=similarity,
                )
            )
    return chunks
