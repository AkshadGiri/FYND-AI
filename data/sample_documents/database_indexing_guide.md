# Database Indexing Guide

## Why indexes exist

A database index is an auxiliary data structure that lets the query engine locate rows without scanning the entire table. Without an index, a query that filters on a column must perform a sequential scan, reading every row and testing the predicate. On a table with fifty million rows, a sequential scan can take seconds, while an index lookup typically touches only a handful of pages. Database indexing improves query performance by reducing the amount of data that needs to be examined.

## B-tree indexes

The B-tree is the default index type in PostgreSQL, MySQL InnoDB and most relational databases. A B-tree keeps keys in sorted order inside a balanced tree of fixed-size pages, so the depth of the tree grows logarithmically with the number of rows. Because the keys are sorted, a B-tree supports equality lookups, range predicates such as `BETWEEN` and `>`, prefix matches with `LIKE 'abc%'`, and `ORDER BY` without an extra sort step. B-trees cannot efficiently answer suffix searches such as `LIKE '%abc'`.

Hash indexes support only equality comparisons. They can be slightly smaller than B-trees for long keys, but they do not help range scans or sorting, so they are rarely the right default.

## Composite indexes and column order

A composite index covers several columns, for example `(customer_id, created_at)`. The order of columns matters. The leftmost prefix rule states that a composite index can be used for queries that filter on the first column, or on the first and second columns, but generally not for queries that filter only on the second column. Place the most selective equality-filtered column first and range-filtered columns last.

A covering index contains every column a query needs, which allows an index-only scan: the engine answers the query from the index alone without visiting the table heap. In PostgreSQL the `INCLUDE` clause adds non-key payload columns to an index to make it covering.

## The cost of indexes

Indexes are not free. Every index introduces storage overhead and increases the cost of write operations, because each `INSERT`, `UPDATE` and `DELETE` must also modify every affected index. A table with eight indexes may see write throughput drop substantially compared with the same table carrying two indexes. Unused indexes should be dropped; PostgreSQL exposes index usage counts in the `pg_stat_user_indexes` view, where an `idx_scan` value of zero over a long period indicates an index that is never read.

Indexes also become bloated over time as rows are updated and deleted. `REINDEX` rebuilds an index from scratch, and `REINDEX CONCURRENTLY` does so without blocking writes.

## Reading query plans

Use `EXPLAIN` to see the plan the optimizer chose and `EXPLAIN ANALYZE` to execute the query and report actual row counts and timings. A plan node labelled `Seq Scan` on a large table, combined with a selective `WHERE` clause, usually signals a missing index. A large gap between estimated rows and actual rows suggests stale statistics; running `ANALYZE` refreshes the planner statistics.

## Selectivity

Selectivity is the fraction of rows a predicate matches. Indexes help most when selectivity is low, meaning the predicate matches a small fraction of the table. For a boolean column where half of the rows are true, the optimizer will usually prefer a sequential scan, because reading half of the table through random index lookups is slower than reading it sequentially. Partial indexes, created with a `WHERE` clause such as `WHERE status = 'pending'`, index only the rows that matter and stay small.
