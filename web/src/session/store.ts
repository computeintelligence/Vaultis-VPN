/**
 * Browser-session-only state: the Threat Shield feed and the assistant chat.
 * Nothing here is ever sent to the server, so a reload clears it — which is
 * exactly the no-logs promise.
 */
import { useEffect, useState } from 'react';

export type ThreatEvent = { id: string; domain: string; category: string; at: number };
export type ChatMessage = { id: string; role: 'user' | 'assistant'; text: string; applied?: string[] };

let threats: ThreatEvent[] = [];
let messages: ChatMessage[] = [];

const threatListeners = new Set<() => void>();
const chatListeners = new Set<() => void>();

function emit(listeners: Set<() => void>) {
  listeners.forEach((listener) => listener());
}

export function addThreatEvent(domain: string, category: string) {
  threats = [
    { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, domain, category, at: Date.now() },
    ...threats,
  ].slice(0, 6);
  emit(threatListeners);
}

export function useThreatEvents(): ThreatEvent[] {
  const [value, setValue] = useState(threats);
  useEffect(() => {
    const listener = () => setValue(threats);
    threatListeners.add(listener);
    listener();
    return () => {
      threatListeners.delete(listener);
    };
  }, []);
  return value;
}

export function addChatMessage(message: Omit<ChatMessage, 'id'>) {
  messages = [...messages, { ...message, id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}` }];
  emit(chatListeners);
}

export function useChatMessages(): ChatMessage[] {
  const [value, setValue] = useState(messages);
  useEffect(() => {
    const listener = () => setValue(messages);
    chatListeners.add(listener);
    listener();
    return () => {
      chatListeners.delete(listener);
    };
  }, []);
  return value;
}
