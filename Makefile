.PHONY: install dev run demo test lint clean web web-dev check

install:
	python3 -m pip install -e .

dev:
	python3 -m pip install -e '.[dev]'

run:
	workforce serve

demo:
	workforce demo

test:
	pytest

lint:
	ruff check src tests

clean:
	find . -type d -name __pycache__ -prune -exec rm -r {} +
	find . -type f -name '*.pyc' -delete


# React console: build into the Python package (served at /) or run Vite with hot reload.
web:
	cd web && npm ci --no-audit --no-fund && npm run build

web-dev:
	cd web && npm run dev

check: lint test
	cd web && npm run typecheck
