# TriageOS: build and test everything.
.PHONY: all model test clean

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

clean:
	$(MAKE) -C csrc clean
	rm -rf shell/model
