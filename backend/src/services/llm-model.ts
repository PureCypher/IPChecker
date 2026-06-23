import { getEnvString } from '../utils/helpers.js';

/**
 * Resolve the LLM model for a provider.
 * openai: a valid Groq model by default (NOT chained to OLLAMA_MODEL).
 * ollama: the local Ollama model.
 */
export function resolveModel(provider: 'openai' | 'ollama'): string {
  if (provider === 'openai') {
    return getEnvString('LLM_MODEL', 'llama-3.3-70b-versatile');
  }
  return getEnvString('OLLAMA_MODEL', 'mistral:latest');
}
