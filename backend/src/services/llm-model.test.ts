import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { resolveModel } from './llm-model.js';

describe('resolveModel', () => {
  const original = process.env;
  beforeEach(() => {
    process.env = { ...original };
    delete process.env.LLM_MODEL;
    delete process.env.OLLAMA_MODEL;
  });
  afterEach(() => {
    process.env = original;
  });

  it('defaults openai to a valid Groq model, not minimax-m2.5', () => {
    expect(resolveModel('openai')).toBe('llama-3.3-70b-versatile');
  });

  it('does not fall back to OLLAMA_MODEL for the openai provider', () => {
    process.env.OLLAMA_MODEL = 'mistral:latest';
    expect(resolveModel('openai')).toBe('llama-3.3-70b-versatile');
  });

  it('honors an explicit LLM_MODEL for openai', () => {
    process.env.LLM_MODEL = 'llama-3.1-8b-instant';
    expect(resolveModel('openai')).toBe('llama-3.1-8b-instant');
  });

  it('defaults ollama to mistral:latest', () => {
    expect(resolveModel('ollama')).toBe('mistral:latest');
  });
});
