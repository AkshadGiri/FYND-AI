# Vector Search Primer

## Dense embeddings

An embedding model maps text to a dense vector of a few hundred to a few thousand dimensions, such that texts with similar meaning are mapped to nearby vectors. The model all-MiniLM-L6-v2 produces 384-dimensional sentence embeddings and is popular because it is small and fast on CPUs. Embeddings capture paraphrases and synonyms: a query about "lowering memory usage" can match a passage that discusses "reducing RAM consumption" even though the two share no keywords.

## Similarity measures

Cosine similarity measures the angle between two vectors and ignores their magnitude; it ranges from -1 to 1. When vectors are normalized to unit length, cosine similarity and dot product produce identical rankings, which is why many systems normalize embeddings at indexing time. Euclidean distance is also used, but for normalized vectors it is a monotonic function of cosine similarity.

## Approximate nearest neighbour search

Exact nearest neighbour search compares the query with every stored vector and becomes slow at millions of vectors. Approximate nearest neighbour (ANN) indexes trade a small amount of recall for large speedups. HNSW, short for Hierarchical Navigable Small World, builds a multi-layer proximity graph in which upper layers contain few nodes with long-range links and lower layers contain all nodes with short-range links. A search starts at the top layer and greedily descends. The parameter `m` controls how many links each node keeps, and `ef_search` controls how many candidates are explored at query time; larger values improve recall at the cost of latency.

## Weaknesses of dense retrieval

Dense retrieval struggles with exact identifiers that the embedding model has never seen, such as error codes, product SKUs, function names and version numbers. A query for an internal code may retrieve passages about vaguely similar topics instead of the single passage containing the code. Lexical retrieval with BM25 excels at exactly these queries, because it scores documents by matching terms weighted by inverse document frequency, so a rare token like an error code receives a very high weight.

## Hybrid search

Hybrid search runs dense and lexical retrieval in parallel and merges the result lists. Reciprocal Rank Fusion merges rankings using only rank positions: each document receives the sum of 1 divided by (k plus its rank) across lists, with k commonly set to 60. Because only ranks are used, RRF needs no score normalization between the incompatible cosine and BM25 scales.

## Reranking

A bi-encoder embeds the query and each passage separately, which makes it fast but limits how precisely it can model their interaction. A cross-encoder feeds the query and passage together through a transformer and outputs a single relevance score, which is far more accurate but too slow to run over a whole corpus. The standard pattern is therefore to retrieve a few dozen candidates cheaply and rerank only those with a cross-encoder.
