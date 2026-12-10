# TriageOS: build and test everything.
.PHONY: all model test test-web replay screens clean

all:
	$(MAKE) -C csrc

model:
	sh shell/train.sh

test: all
	$(MAKE) -C csrc test
	sh tests/test_shell.sh
	sh tests/test_engine.sh
	node --test server/test/api.test.js
	sh tests/smoke.sh

# Frontend: type-check, bundle, then the browser suite against the real gateway
# (needs npm and Playwright's Chromium: cd web && npx playwright install chromium).
test-web: all
	cd web && npm ci --no-audit --no-fund && npm run build && npm run e2e

# Re-record the offline replay (web/public/replay/hero.json) from a real hero run.
replay: all
	node web/scripts/record-replay.mjs

# Report screenshots (T-703): real terminal sessions + website -> docs/screens/
screens: all
	cd web && npm run build
	sh tests/screens/sessions.sh docs/screens/terminal
	node tests/screens/render.mjs

clean:
	$(MAKE) -C csrc clean
	rm -rf shell/model
