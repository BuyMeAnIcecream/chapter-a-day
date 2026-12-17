#!/bin/sh
# Starts nginx with the container's own DNS server as its resolver (see nginx.conf),
# so it can look up the API server on Railway and in docker compose alike.
set -e
dns=$(awk '/^nameserver/ { print $2; exit }' /etc/resolv.conf)
case "$dns" in
  *:*) dns="[$dns]" ;; # IPv6 addresses go in brackets
esac
sed -i "s|__DNS_RESOLVER__|${dns:-8.8.8.8}|" /etc/nginx/conf.d/default.conf
exec nginx -g 'daemon off;'
