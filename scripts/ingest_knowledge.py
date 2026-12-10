"""Chunk, embed, and index the Markdown knowledge documents."""

from pathlib import Path

from backend.rag import (
    PROJECT_ROOT,
    get_collection,
    get_embedding_model,
)

KNOWLEDGE_DIRECTORY = PROJECT_ROOT / "knowledge"
CHUNK_SIZE = 500
CHUNK_OVERLAP = 100


def split_text(text: str, chunk_size: int = CHUNK_SIZE, overlap: int = CHUNK_OVERLAP) -> list[str]:
    """Split text into bounded chunks with overlap, preferring word boundaries."""
    if chunk_size <= 0 or overlap < 0 or overlap >= chunk_size:
        raise ValueError("Chunk size must be positive and overlap must be smaller than the chunk.")

    text = text.strip()
    chunks = []
    start = 0
    while start < len(text):
        end = min(start + chunk_size, len(text))
        if end < len(text):
            boundary = text.rfind(" ", start + chunk_size // 2, end)
            if boundary > start:
                end = boundary

        chunk = text[start:end].strip()
        if chunk:
            chunks.append(chunk)
        if end >= len(text):
            break
        start = max(start + 1, end - overlap)
    return chunks


def ingest() -> int:
    documents = []
    metadatas = []
    ids = []

    for path in sorted(KNOWLEDGE_DIRECTORY.glob("*.md")):
        content = path.read_text(encoding="utf-8")
        for index, chunk in enumerate(split_text(content)):
            documents.append(chunk)
            metadatas.append({"source": path.name, "chunk_index": index})
            ids.append(f"{path.name}:{index}")

    if not documents:
        raise RuntimeError(f"No Markdown knowledge documents found in {KNOWLEDGE_DIRECTORY}.")

    model = get_embedding_model()
    embeddings = model.encode(
        documents,
        normalize_embeddings=True,
        show_progress_bar=True,
    ).tolist()
    collection = get_collection()
    existing_ids = collection.get(include=["metadatas"])["ids"]
    if existing_ids:
        collection.delete(ids=existing_ids)
    collection.add(
        ids=ids,
        documents=documents,
        metadatas=metadatas,
        embeddings=embeddings,
    )
    print(f"Indexed {len(documents)} chunks from {len(set(item['source'] for item in metadatas))} files.")
    return len(documents)


if __name__ == "__main__":
    ingest()
