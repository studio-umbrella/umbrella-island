import asyncio
import json
import os
import sys

sys.stdout.reconfigure(encoding="utf-8")
sys.stdin.reconfigure(encoding="utf-8")


def emit(obj):
    print(json.dumps(obj, ensure_ascii=False), flush=True)


async def run_prompt(prompt: str, api_key: str, provider: str, model_name: str):
    tool_task = None
    try:
        from google.antigravity import (
            Agent,
            CapabilitiesConfig,
            LocalAgentConfig,
            LocalOpenAIAgentConfig,
        )

        if provider == "openai":
            os.environ["OPENAI_API_KEY"] = api_key
            cfg = LocalOpenAIAgentConfig(
                api_key=api_key,
                model=model_name or "gpt-4o-mini",
                capabilities=CapabilitiesConfig(),
            )
        else:
            os.environ["GEMINI_API_KEY"] = api_key
            kwargs = {"api_key": api_key, "capabilities": CapabilitiesConfig()}
            if model_name:
                kwargs["model"] = model_name
            cfg = LocalAgentConfig(**kwargs)

        async with Agent(cfg) as agent:
            response = await agent.chat(prompt)

            async def pump_tools():
                try:
                    async for call in response.tool_calls:
                        emit({"type": "tool", "name": getattr(call, "name", "tool")})
                except asyncio.CancelledError:
                    pass
                except Exception:
                    pass

            tool_task = asyncio.create_task(pump_tools())
            async for token in response:
                if token:
                    emit({"type": "delta", "delta": str(token)})
            await tool_task
            emit({"type": "done"})
    except Exception as exc:
        emit({"type": "error", "error": str(exc)})
    finally:
        if tool_task and not tool_task.done():
            tool_task.cancel()
            try:
                await tool_task
            except BaseException:
                pass


if __name__ == "__main__":
    try:
        raw = sys.stdin.read()
        data = json.loads(raw) if raw.strip() else {}
    except Exception as exc:
        emit({"type": "error", "error": f"Invalid request JSON: {exc}"})
        sys.exit(0)

    asyncio.run(
        run_prompt(
            data.get("prompt", ""),
            data.get("apiKey", ""),
            data.get("provider", "gemini"),
            data.get("model", ""),
        )
    )
