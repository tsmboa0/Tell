# ClickHouse for Railway: listens on the private network (IPv4/IPv6), memory capped to fit the Hobby plan.
FROM clickhouse/clickhouse-server:25.3
COPY infra/clickhouse/config.d/ /etc/clickhouse-server/config.d/
COPY infra/clickhouse/users.d/ /etc/clickhouse-server/users.d/
