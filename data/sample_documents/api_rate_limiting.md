# API Rate Limiting Design

## Purpose

Rate limiting protects an API from overload, enforces fair usage between tenants and limits the damage of credential stuffing and scraping. A limiter decides, for each incoming request, whether the caller still has budget in the current period.

## Algorithms

The fixed window algorithm counts requests per client in discrete intervals such as one minute. It is simple and memory efficient, but it allows bursts at window boundaries: a client can send its full quota at the end of one window and again at the start of the next, briefly doubling the intended rate.

The sliding window log algorithm stores a timestamp for every request and counts those within the trailing interval. It is precise but memory intensive. The sliding window counter algorithm approximates it by weighting the previous window's count by the fraction of that window still overlapping the trailing interval.

The token bucket algorithm gives each client a bucket with a maximum capacity of tokens. Tokens are added at a constant refill rate, and each request consumes one token. Requests are rejected when the bucket is empty. Because the bucket can fill up to its capacity, the token bucket allows short bursts while enforcing a long-term average rate. The leaky bucket algorithm, by contrast, processes requests at a constant outflow rate and smooths bursts into a steady stream, queueing or dropping excess requests.

## Responding to limited clients

When a client exceeds its limit, the API should respond with HTTP status `429 Too Many Requests`. The response should include a `Retry-After` header indicating how many seconds the client must wait before retrying. Many APIs also expose `X-RateLimit-Limit`, `X-RateLimit-Remaining` and `X-RateLimit-Reset` headers so that well-behaved clients can pace themselves before hitting the limit. Clients should retry with exponential backoff and jitter to avoid synchronized retry storms.

## Distributed rate limiting

When an API runs on many instances, per-instance counters allow a client to exceed the global limit by spreading requests across instances. A shared store such as Redis solves this. A common implementation uses an atomic Lua script that reads the bucket state, refills tokens based on elapsed time, decrements and writes back in a single round trip, avoiding race conditions between concurrent requests.

## Choosing keys

Limits can be keyed on API key, user ID, IP address or a combination. IP-based limits are unreliable behind carrier-grade NAT, where thousands of mobile users share an address. Authenticated endpoints should key on the API key or account, and expensive endpoints such as search or export should carry separate, lower limits than cheap reads.
