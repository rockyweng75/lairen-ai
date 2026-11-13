#!/bin/bash
# Claude Code 雲端環境 Setup script：Node 22 與 PostgreSQL 16 已內建，這裡只負責啟動資料庫並建立開發用帳號
service postgresql start || true
su postgres -c "psql -tc \"SELECT 1 FROM pg_roles WHERE rolname='home'\" | grep -q 1 || psql -c \"CREATE ROLE home LOGIN SUPERUSER PASSWORD 'home'\"" || true
su postgres -c "psql -tc \"SELECT 1 FROM pg_database WHERE datname='home_inventory'\" | grep -q 1 || createdb -O home home_inventory" || true
su postgres -c "psql -tc \"SELECT 1 FROM pg_database WHERE datname='home_inventory_test'\" | grep -q 1 || createdb -O home home_inventory_test" || true
exit 0
