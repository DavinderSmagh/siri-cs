"""Provider adapter for language-model replies and function tools."""

import asyncio
import inspect
import json
import logging
import os
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any

from dotenv import load_dotenv
from groq import APIError, AsyncGroq, RateLimitError

load_dotenv()

logger = logging.getLogger(__name__)

RATE_LIMIT_FALLBACK = (
    "I'm sorry, I'm having trouble responding right now. Please try again in a "
    "moment or contact a human support agent."
)
TOOL_LOOP_FALLBACK = (
    "I'm sorry, I couldn't complete that request. Please try again or contact a "
    "human support agent."
)
MAX_TOOL_ROUNDS = 5

ToolHandler = Callable[..., Any]
Message = dict[str, Any]

_client: AsyncGroq | None = None


@dataclass(frozen=True)
class ReplyResult:
    text: str
    tools_used: bool


class LLMError(Exception):
    """Raised when the configured language-model provider cannot complete a request."""


class LLMConfigurationError(LLMError):
    """Raised when required provider configuration is missing."""


def _get_client() -> AsyncGroq:
    global _client

    api_key = os.getenv("GROQ_API_KEY")
    if not api_key:
        raise LLMConfigurationError("The chatbot is not configured. Set GROQ_API_KEY.")
    if _client is None:
        _client = AsyncGroq(api_key=api_key)
    return _client


async def close_llm_client() -> None:
    """Close the provider client during application shutdown."""
    global _client

    if _client is not None:
        await _client.close()
        _client = None


async def _create_completion(client: AsyncGroq, request: dict[str, Any]) -> Any | None:
    for attempt in range(2):
        try:
            return await client.chat.completions.create(**request)
        except RateLimitError as error:
            if attempt == 0:
                logger.warning("Groq rate limit reached; retrying once")
                await asyncio.sleep(1)
            else:
                logger.error("Groq rate limit persisted after one retry: %s", error)
                return None
        except APIError as error:
            logger.exception("Groq request failed")
            raise LLMError("The language-model request failed.") from error
    return None


async def _run_tool(handler: ToolHandler, arguments: dict[str, Any]) -> Any:
    if inspect.iscoroutinefunction(handler):
        return await handler(**arguments)

    result = await asyncio.to_thread(handler, **arguments)
    if inspect.isawaitable(result):
        return await result
    return result


def _tool_result_content(result: Any) -> str:
    if isinstance(result, str):
        return result
    return json.dumps(result, ensure_ascii=True, default=str)


async def generate_reply(
    system_prompt: str,
    history: Sequence[Mapping[str, Any]],
    tools: Sequence[Mapping[str, Any]] | None,
    tool_handlers: Mapping[str, ToolHandler] | None,
) -> ReplyResult:
    """Generate a reply and execute OpenAI-style function calls when provided."""
    client = _get_client()
    model = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b")
    messages: list[Message] = [
        {"role": "system", "content": system_prompt},
        *(dict(message) for message in history),
    ]
    request: dict[str, Any] = {
        "model": model,
        "max_tokens": 300,
        "messages": messages,
    }
    if tools:
        request["tools"] = [dict(tool) for tool in tools]

    tools_used = False
    for _ in range(MAX_TOOL_ROUNDS):
        response = await _create_completion(client, request)
        if response is None:
            return ReplyResult(RATE_LIMIT_FALLBACK, tools_used)
        if not response.choices:
            raise LLMError("The language model returned no choices.")

        message = response.choices[0].message
        tool_calls = message.tool_calls or []
        if not tool_calls:
            reply = message.content.strip() if message.content else ""
            if not reply:
                raise LLMError("The language model returned an empty response.")
            return ReplyResult(reply, tools_used)

        tools_used = True
        messages.append({
            "role": "assistant",
            "content": message.content or "",
            "tool_calls": [
                {
                    "id": tool_call.id,
                    "type": "function",
                    "function": {
                        "name": tool_call.function.name,
                        "arguments": tool_call.function.arguments,
                    },
                }
                for tool_call in tool_calls
            ],
        })

        handlers = tool_handlers or {}
        for tool_call in tool_calls:
            name = tool_call.function.name
            try:
                arguments = json.loads(tool_call.function.arguments or "{}")
            except json.JSONDecodeError:
                logger.warning("Model returned invalid JSON arguments for tool %s", name)
                result: Any = {"error": "The tool arguments were invalid."}
            else:
                handler = handlers.get(name)
                if handler is None:
                    logger.warning("No handler is registered for tool %s", name)
                    result = {"error": "This tool is not available."}
                elif not isinstance(arguments, dict):
                    result = {"error": "The tool arguments must be a JSON object."}
                else:
                    result = await _run_tool(handler, arguments)

            messages.append({
                "role": "tool",
                "tool_call_id": tool_call.id,
                "name": name,
                "content": _tool_result_content(result),
            })

        request["messages"] = messages

    logger.error("Groq exceeded the maximum number of tool-call rounds")
    return ReplyResult(TOOL_LOOP_FALLBACK, tools_used)
