.PHONY: demo up browser ios phone online build check clean help

PORT ?= 5173

help:
	@echo "Kirana AI commands:"
	@echo "  make demo     Install deps, choose a free port, open browser + iOS Simulator if available"
	@echo "  make up       Same as make demo"
	@echo "  make browser  Start demo and open only the desktop browser"
	@echo "  make ios      Start demo and open only iOS Simulator if available"
	@echo "  make phone    Start demo and print an iPhone URL for the same Wi-Fi"
	@echo "  make online   Start demo and print a public HTTPS URL for phone access"
	@echo "  make build    Type-check and build the app"
	@echo "  make check    Build and type-check Supabase Edge Function sources"
	@echo "  make clean    Remove generated build artifacts"

node_modules/.package-lock.json: package.json package-lock.json
	npm install

demo up: node_modules/.package-lock.json
	PORT=$(PORT) OPEN_BROWSER=1 OPEN_SIMULATOR=1 npm run demo

browser: node_modules/.package-lock.json
	PORT=$(PORT) OPEN_BROWSER=1 OPEN_SIMULATOR=0 npm run demo

ios: node_modules/.package-lock.json
	PORT=$(PORT) OPEN_BROWSER=0 OPEN_SIMULATOR=1 npm run demo

phone: node_modules/.package-lock.json
	PORT=$(PORT) PHONE=1 OPEN_BROWSER=1 OPEN_SIMULATOR=0 npm run demo

online: node_modules/.package-lock.json
	VITE_AGENT_MODE=real VITE_AGENT_RUN_URL=/api/agent/run VITE_AGENT_STREAM_URL=/api/agent/stream npm run build
	PORT=$(PORT) ONLINE=1 STATIC_SERVER=1 OPEN_BROWSER=1 OPEN_SIMULATOR=0 npm run demo

build: node_modules/.package-lock.json
	VITE_AGENT_MODE=real VITE_AGENT_RUN_URL=/api/agent/run VITE_AGENT_STREAM_URL=/api/agent/stream npm run build

check: node_modules/.package-lock.json
	VITE_AGENT_MODE=real VITE_AGENT_RUN_URL=/api/agent/run VITE_AGENT_STREAM_URL=/api/agent/stream npm run build
	npx tsc --noEmit --allowImportingTsExtensions --moduleResolution Bundler --module ESNext --target ES2022 --lib ES2022,DOM supabase/functions/agent-run/index.ts supabase/functions/kroger-auth-url/index.ts supabase/functions/kroger-oauth-callback/index.ts
	@! rg -n "fc[-]fe|sk[_]c8|W[I]s120|grocery[-]assistant[-]bbcf9nz4|nvapi[-]" -g '!node_modules' -g '!dist' -g '!package-lock.json' . || (echo "Secret-like value found. Do not commit secrets." && exit 1)

clean:
	rm -rf dist .playwright-cli output
	rm -f *.tsbuildinfo vite.config.js vite.config.d.ts .kirana-demo.pid .kirana-demo.log
