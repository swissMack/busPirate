# Everything you need, without remembering any of it.
.DEFAULT_GOAL := help
VENV := .venv
PY := $(VENV)/bin/python
# The UI test's own demo server — off the default 8765, which is where a real
# dashboard lives.
UI_PORT := 8799
# The Bit Pirate firmware checkout (geo-tp's ESP32-Bit-Pirate plus this repo's
# patches), on its one shared branch. Override: make firmware FW_DIR=...
FW_DIR ?= $(HOME)/Documents/GitHub/ESP32-Bit-Pirate-lcd
FW_BRANCH := bitpirate
PIO ?= $(shell command -v pio || echo $(HOME)/.platformio/penv/bin/pio)

.PHONY: help setup dash demo mcp-demo test ui-test ports firmware clean

help:  ## show this help
	@grep -hE '^[a-z-]+:.*?## ' $(MAKEFILE_LIST) | \
	  awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[1m%-8s\033[0m %s\n", $$1, $$2}'

$(PY):
	python3 -m venv $(VENV)
	$(VENV)/bin/pip install --quiet --upgrade pip
	$(VENV)/bin/pip install --quiet -e ".[dev,web]"

setup: $(PY)  ## create .venv and install everything

dash: $(PY)  ## open the dashboard against a real Bus Pirate
	$(PY) -m buspirate dashboard

demo: $(PY)  ## open the dashboard against a simulated device (no hardware)
	$(PY) -m buspirate dashboard --demo

VARIANT := v3
mcp-demo:  ## the MCP server against a simulated board (VARIANT=v3|v4|bitpirate|bp6)
	uv run --isolated --python 3.13 --with-editable '.[mcp]' python -m buspirate mcp --demo --variant $(VARIANT)

test: $(PY)  ## run the test suite
	$(PY) -m pytest -q

ports: $(PY)  ## list serial ports and flag the likely Bus Pirate
	$(PY) -m buspirate ports

ui-test: $(PY)  ## drive the real frontend in jsdom (needs node, jsdom, ws)
	@node -e "require.resolve('jsdom')" 2>/dev/null || \
	  { echo "install first:  npm install jsdom ws"; exit 1; }
	@BUSPIRATE_SIM_WIFI=none $(PY) -m buspirate dashboard --demo --no-browser --port-number $(UI_PORT) & \
	  sleep 4; \
	  BUSPIRATE_UI_BASE=http://127.0.0.1:$(UI_PORT) node tests/ui/frontend.mjs; \
	  status=$$?; pkill -f "port-number $(UI_PORT)"; exit $$status

firmware:  ## build every Bit Pirate firmware (OLED and touch) and the touch screen's
	@test "$$(git -C "$(FW_DIR)" branch --show-current)" = "$(FW_BRANCH)" || \
	  { echo "$(FW_DIR) is not on branch $(FW_BRANCH)"; exit 1; }
	cd "$(FW_DIR)" && $(PIO) test -e native-tests
	cd "$(FW_DIR)" && $(PIO) run -e s3-devkit -e s3-devkit-n16-r8 -e s3-devkit-touch
	cd display && $(PIO) test -e native && $(PIO) run -e waveshare-lcd2

clean:  ## remove the virtualenv and caches
	rm -rf $(VENV) .pytest_cache **/__pycache__
