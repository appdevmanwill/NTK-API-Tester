# Supported Providers — Quick Reference

**V12 clarification (2026-09-30):** The historical catalog below is not a live validation claim. Groq alone received controlled live validation; see `LIVE_TEST_RESULTS_GROQ.md`. Free-plan access does not imply zero published price. Groq pricing is dated official metadata; access stays `listed_not_verified` until generation establishes `verified_generation`. Speech/moderation and unknown models are excluded from generic text probes. Other providers retain their V11 contract/mock status.

NTK API Tester v5 supports 25+ AI providers with 7 primary providers receiving full adapter validation.

---

## V5 Primary Providers (Fully Validated)

| Provider | Adapter | Base URL | Auth Method | Docs |
|----------|---------|----------|-------------|------|
| **OpenAI** | OpenAI Compatible | `https://api.openai.com/v1` | Bearer token | [platform.openai.com/docs](https://platform.openai.com/docs) |
| **Google Gemini** | OpenAI Compatible | `https://generativelanguage.googleapis.com/v1beta/openai` | Bearer token | [ai.google.dev/docs](https://ai.google.dev/docs) |
| **Anthropic** | Native Anthropic | `https://api.anthropic.com/v1` | x-api-key header | [docs.anthropic.com](https://docs.anthropic.com/) |
| **OpenRouter** | OpenAI Compatible | `https://openrouter.ai/api/v1` | Bearer token | [openrouter.ai/docs](https://openrouter.ai/docs) |
| **Groq** | Groq Extended | `https://api.groq.com/openai/v1` | Bearer token | [console.groq.com/docs](https://console.groq.com/docs) |
| **OpenCode Zen** | Multi-Protocol | `https://opencode.ai/zen/v1` | Bearer token | [opencode.ai/docs](https://opencode.ai/docs) |
| **Custom** | OpenAI Compatible | User-provided | Bearer token (default) | — |

---

## All Supported Providers

| Provider | OpenAI-Compatible | Default Base URL | Free Models | Category |
|----------|:-:|---|:-:|---|
| **OpenAI** | Yes | https://api.openai.com/v1 | No | Major |
| **Google Gemini** | No | https://generativelanguage.googleapis.com/v1 | Yes | Major |
| **Anthropic** | No | https://api.anthropic.com/v1 | No | Major |
| **OpenRouter** | Yes | https://openrouter.ai/api/v1 | Yes | Major |
| **OpenCode Zen** | Yes | https://api.opencodezen.ai/v1 | Yes | Major |
| **Groq** | Yes | https://api.groq.com/openai/v1 | Yes | Open Source |
| **xAI / Grok** | Yes | https://api.x.ai/v1 | No | Major |
| **Cerebras** | Yes | https://api.cerebras.ai/v1 | Yes | Open Source |
| **NVIDIA** | Yes | https://integrate.api.nvidia.com/v1 | Yes | Cloud |
| **Mistral** | Yes | https://api.mistral.ai/v1 | Yes | Major |
| **DeepSeek** | Yes | https://api.deepseek.com/v1 | Yes | Open Source |
| **Cohere** | No | https://api.cohere.com/v2 | No | Major |
| **Together AI** | Yes | https://api.together.xyz/v1 | Yes | Open Source |
| **Fireworks AI** | Yes | https://api.fireworks.ai/inference/v1 | No | Open Source |
| **DeepInfra** | Yes | https://api.deepinfra.com/v1/openai | Yes | Open Source |
| **Hugging Face** | Yes | https://api-inference.huggingface.co/v1 | Yes | Open Source |
| **Cloudflare Workers AI** | No | — | Yes | Cloud |
| **Replicate** | No | https://api.replicate.com/v1 | No | Cloud |
| **Perplexity** | Yes | https://api.perplexity.ai | No | Major |
| **Moonshot / Kimi** | Yes | https://api.moonshot.cn/v1 | No | Major |
| **Z.ai / GLM** | Yes | https://open.bigmodel.cn/api/paas/v4 | Yes | Major |
| **Alibaba / Qwen** | No | — | Yes | Major |
| **SiliconFlow** | Yes | https://api.siliconflow.cn/v1 | Yes | Open Source |
| **Azure OpenAI** | Yes | *(user-provided)* | No | Cloud |
| **AWS Bedrock** | No | *(user-provided)* | No | Cloud |
| **Google Vertex AI** | No | *(user-provided)* | No | Cloud |
| **Custom OpenAI-Compatible** | Yes | *(user-provided)* | — | Custom |
| **Custom Provider** | No | *(user-provided)* | — | Custom |

---

## Official Documentation Links

| Provider | Documentation URL |
|----------|-------------------|
| OpenAI | https://platform.openai.com/docs/api-reference |
| Google Gemini | https://ai.google.dev/api/rest |
| Anthropic | https://docs.anthropic.com/en/api |
| OpenRouter | https://openrouter.ai/docs |
| Groq | https://console.groq.com/docs/api-reference |
| OpenCode Zen | https://opencode.ai/docs |
| xAI | https://docs.x.ai/docs |
| Cerebras | https://inference-docs.cerebras.ai |
| NVIDIA | https://docs.api.nvidia.com/nim/reference |
| Mistral | https://docs.mistral.ai/api/ |
| DeepSeek | https://platform.deepseek.com/api-docs |
| Cohere | https://docs.cohere.com/reference |
| Together AI | https://docs.together.ai/reference |
| Fireworks AI | https://docs.fireworks.ai/api-reference |
| DeepInfra | https://deepinfra.com/docs/api |
| Hugging Face | https://huggingface.co/docs/api-inference/detailed_parameters |
| Perplexity | https://docs.perplexity.ai |
| Moonshot | https://platform.moonshot.cn/docs |
| Z.ai / GLM | https://open.bigmodel.cn/dev/api |
| SiliconFlow | https://docs.siliconflow.cn |

---

## Provider Categories

- **Major** — Well-known commercial AI providers (OpenAI, Google, Anthropic, etc.)
- **Open Source** — Providers specializing in open-source model inference (Groq, Cerebras, Together, etc.)
- **Cloud** — Enterprise cloud AI services (Azure, AWS, Cloudflare)
- **Custom** — User-defined providers with custom configuration

---

## How to Add a Custom Provider

1. Click **API Keys** in the sidebar
2. Click **Add API Key**
3. Select **Custom OpenAI-Compatible API** or **Custom Provider** from the dropdown
4. Enter your **Base URL** (required for custom providers)
5. Paste your API key
6. Give it a friendly name
7. Save

For OpenAI-compatible APIs, the adapter will use standard `/models` and `/chat/completions` endpoints. For non-compatible providers, only basic chat testing is supported.
