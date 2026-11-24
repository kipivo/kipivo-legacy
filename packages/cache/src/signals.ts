import { log } from "@kipivo/logger";
import type { Redis, RedisOptions } from "ioredis";

type Channel = {
  listeners: Set<() => void>;
  established?: boolean;
  subscribed?: Promise<void> | undefined;
};

type Subscriber = { client: Redis; connecting?: Promise<void> | undefined };

export function createSignalSubscriptions(publisher: Redis) {
  const channels = new Map<string, Channel>();
  let subscriber: Subscriber | undefined;
  let closed = false;

  function subscribeChannel(client: Redis, name: string, channel: Channel) {
    if (channel.subscribed) return channel.subscribed;
    const subscribed = client.subscribe(name).then(
      () => {
        channel.established = true;
      },
      (error: unknown) => {
        if (channel.subscribed === subscribed) channel.subscribed = undefined;
        throw error;
      },
    );
    channel.subscribed = subscribed;
    return subscribed;
  }

  function getSubscriber(): Subscriber {
    if (subscriber) return subscriber;

    const client = publisher.duplicate<Partial<RedisOptions>>({
      socketTimeout: undefined,
      autoResubscribe: false,
      maxRetriesPerRequest: 0,
      retryStrategy: (attempt) =>
        channels.size ? Math.min(100 * 2 ** (attempt - 1), 5_000) : null,
    });
    const connection = { client };
    client.on("error", () =>
      log.error({
        action: "redis.signal_connection_failed",
        message: "Redis signal connection failed.",
      }),
    );
    client.on("close", () => {
      for (const channel of channels.values()) channel.subscribed = undefined;
    });
    client.on("ready", () => {
      // Resume only channels with live listeners. Redis does not replay missed signals.
      for (const [name, channel] of channels) {
        if (!channel.established) continue;
        void subscribeChannel(client, name, channel).catch(() => {
          if (client.status === "ready") {
            log.warn({
              action: "redis.signal_subscribe_failed",
              message: "Redis signal subscription failed.",
            });
          }
        });
      }
    });
    client.on("message", (name, message) => {
      const channel = channels.get(name);
      if (message !== "" || !channel) return;
      // A listener may register another listener while handling this signal.
      const listeners = Array.from(channel.listeners);
      for (const notify of listeners) {
        if (!channel.listeners.has(notify)) continue;
        try {
          notify();
        } catch {
          log.warn({
            action: "redis.signal_listener_failed",
            message: "Redis signal listener failed.",
          });
        }
      }
    });
    subscriber = connection;
    return connection;
  }

  return {
    async subscribe(name: string, notify: () => void): Promise<() => void> {
      if (closed) throw new Error("Redis cache is closed.");
      const connection = getSubscriber();
      const { client } = connection;
      const channel = channels.get(name) ?? { listeners: new Set<() => void>() };
      // Each registration owns its reference, even when the callback is shared.
      const listener = () => notify();
      channel.listeners.add(listener);
      channels.set(name, channel);

      function stop() {
        if (!channel.listeners.delete(listener) || channel.listeners.size) return;
        channels.delete(name);
        if (client.status === "ready") {
          void client.unsubscribe(name).catch(() => {
            // A failed unsubscribe can leave stale state on the socket. Reconnect from live listeners.
            if (!closed && client.status === "ready") client.disconnect(true);
          });
        }
      }

      try {
        if (client.status !== "ready") {
          if (client.status === "wait" || client.status === "end") {
            connection.connecting ??= client.connect().finally(() => {
              connection.connecting = undefined;
            });
          }
          if (!connection.connecting) throw new Error("Redis signal connection is unavailable.");
          await connection.connecting;
        }
        await subscribeChannel(client, name, channel);
        if (closed) throw new Error("Redis cache is closed.");
        return stop;
      } catch (error) {
        stop();
        throw error;
      }
    },

    close(): void {
      closed = true;
      for (const channel of channels.values()) channel.listeners.clear();
      channels.clear();
      subscriber?.client.disconnect();
    },
  };
}
