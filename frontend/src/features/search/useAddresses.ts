import { useEffect, useState } from 'react';

import { type Address, searchAddresses } from '../../services/addresses';

interface Answer {
  text: string;
  addresses: Address[];
  problem: string | null;
}

/** Waits for a pause in typing, to be fair to a free service. */
const PAUSE_MS = 350;
const SHORTEST = 3;
const NOTHING: Answer = { text: '', addresses: [], problem: null };

/** Addresses that match what is being typed. */
export function useAddresses(typed: string) {
  const text = typed.trim();
  const isLongEnough = text.length >= SHORTEST;
  const [answer, setAnswer] = useState(NOTHING);

  useEffect(() => {
    if (!isLongEnough) return;
    const controller = new AbortController();
    const search = async () => {
      try {
        const addresses = await searchAddresses(text, controller.signal);
        setAnswer({ text, addresses, problem: null });
      } catch (error) {
        if (controller.signal.aborted) return;
        setAnswer({ text, addresses: [], problem: (error as Error).message });
      }
    };
    const timer = window.setTimeout(() => void search(), PAUSE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [text, isLongEnough]);

  const isLoading = isLongEnough && answer.text !== text;
  // Older results would answer a question that is no longer being asked.
  return isLongEnough && !isLoading ? { ...answer, isLoading } : { ...NOTHING, isLoading };
}
