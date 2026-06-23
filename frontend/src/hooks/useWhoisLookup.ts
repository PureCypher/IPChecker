import { useState, useCallback } from 'react';
import type { WhoisResponse } from '@ipintel/shared';
import { apiClient, ApiError } from '../lib/api';

interface WhoisLookupState {
  result: WhoisResponse | null;
  isLoading: boolean;
  error: string | null;
}

export function useWhoisLookup() {
  const [state, setState] = useState<WhoisLookupState>({
    result: null,
    isLoading: false,
    error: null,
  });

  const lookup = useCallback(async (target: string) => {
    setState({ result: null, isLoading: true, error: null });

    try {
      const result = await apiClient.fetchWhois(target);
      setState({ result, isLoading: false, error: null });
    } catch (error) {
      const message =
        error instanceof ApiError
          ? error.message
          : error instanceof Error
            ? error.message
            : 'WHOIS lookup failed';
      setState({ result: null, isLoading: false, error: message });
    }
  }, []);

  const clear = useCallback(() => {
    setState({ result: null, isLoading: false, error: null });
  }, []);

  return { ...state, lookup, clear };
}
