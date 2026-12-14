.DEFAULT_GOAL := dev
.PHONY: dev install eval snapshot test check screenshots
export NEXT_TELEMETRY_DISABLED := 1

dev install eval:
	./run.sh $@

snapshot:
	DEMO_MODE=true ./run.sh eval
	cd backend && ../.venv/bin/python -m app.export_demo

test: install
	cd backend && DEMO_MODE=true ../.venv/bin/python -m pytest -q
	cd frontend && npm test

check: test snapshot
	cd backend && ../.venv/bin/ruff check . && ../.venv/bin/ruff format --check .
	cd frontend && npm run typecheck && npm run lint && npm run build

screenshots:
	cd frontend && npm run screenshots
