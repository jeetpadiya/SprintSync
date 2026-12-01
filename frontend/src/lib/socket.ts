import { io, Socket } from "socket.io-client";

let socketInstance: Socket | null = null;

export function resolveSocketUrl(): string {
  const explicitUrl = process.env.NEXT_PUBLIC_SOCKET_URL?.trim();
  if (explicitUrl) {
    return explicitUrl;
  }

  const apiUrl = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (apiUrl && (apiUrl.startsWith("http://") || apiUrl.startsWith("https://"))) {
    return new URL(apiUrl).origin;
  }

  if (typeof window !== "undefined") {
    return `${window.location.protocol}//${window.location.hostname}:5000`;
  }

  throw new Error(
    'FATAL: "NEXT_PUBLIC_SOCKET_URL" or an absolute "NEXT_PUBLIC_API_URL" is required outside the browser.'
  );
}

export function getOrCreateSocket(): Socket {
  if (!socketInstance) {
    socketInstance = io(resolveSocketUrl(), {
      withCredentials: true,
      autoConnect: false,
      transports: ["websocket", "polling"],
      reconnectionAttempts: 10,
      reconnectionDelay: 1000,
    });
  }
  return socketInstance;
}

export function getSocket(): Socket | null {
  return socketInstance;
}

export function getActiveSocketId(): string | undefined {
  if (socketInstance?.connected && socketInstance.id) {
    return socketInstance.id;
  }
  return undefined;
}

export function disconnectSocket(): void {
  if (socketInstance) {
    socketInstance.disconnect();
  }
}
