"""The touch-screen firmware patch: its own env on GPIO 8/9, the OLED builds untouched,
and the same link lines the screen and the Mac simulator use."""

import importlib.util
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PATCH = ROOT / "firmware" / "bitpirate-1.8-touch.patch"

_spec = importlib.util.spec_from_file_location("display_sim", ROOT / "scripts" / "display_sim.py")
display_sim = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(display_sim)


def _lines(sign):
    return [line[1:] for line in PATCH.read_text().splitlines()
            if line.startswith(sign) and not line.startswith(sign * 3)]


def test_patch_adds_the_touch_env_on_gpio_8_9():
    added = "\n".join(_lines("+"))
    assert "[env:s3-devkit-touch]" in added
    assert "-DREMOTE_TX_PIN=8" in added
    assert "-DREMOTE_RX_PIN=9" in added


def test_patch_leaves_the_oled_builds_alone():
    removed = "\n".join(_lines("-"))
    assert "-DOLED_SDA_PIN" not in removed  # the OLED envs keep their flags
    assert "-DOLED_SCL_PIN" not in removed
    # the board still picks the OLED when its flags are set
    assert "#elif defined(OLED_SDA_PIN)" in "\n".join(_lines("+"))


def test_the_firmware_fixture_is_the_simulator_line():
    # test_RemoteLinkTransformer.cpp pins RemoteLinkTransformer::mode() to this string.
    fixture = re.search(r'I2C_FIXTURE = "([^"]+)"', "\n".join(_lines("+")))
    assert fixture is not None
    assert fixture.group(1) == display_sim.mode_line("I2C")


def test_patch_files():
    files = set(re.findall(r"^diff --git a/(\S+)", PATCH.read_text(), re.M))
    assert files == {
        "platformio.ini",
        "src/Boards/Common/Views/RemoteView.cpp",
        "src/Boards/Common/Views/RemoteView.h",
        "src/Boards/S3DevKit/S3DevKitBoard.h",
        "src/Controllers/DioController.cpp",
        "src/Controllers/DioController.h",
        "src/Dispatchers/ActionDispatcher.cpp",
        "src/Dispatchers/ActionDispatcher.h",
        "src/Managers/CommandLineManager.cpp",
        "src/Managers/CommandLineManager.h",
        "src/States/RemoteHizRequest.h",
        "src/Transformers/DioPinRoles.h",
        "src/Transformers/RemoteLinkTransformer.cpp",
        "src/Transformers/RemoteLinkTransformer.h",
        "test/Managers/test_CommandLineManager.cpp",
        "test/States/test_RemoteHizRequest.cpp",
        "test/Transformers/test_DioPinRoles.cpp",
        "test/Transformers/test_RemoteLinkTransformer.cpp",
        "test/test_main.cpp",
    }


def test_screen_hiz_resets_the_dock_pins_dio_may_drive():
    # Leaving DIO resets nothing in the firmware, so a HiZ from the screen
    # must reset the same pins the app's HiZ does (bitpirate_modes.DIO.release).
    from buspirate.boards.bitpirate_modes import DOCK_GPIOS

    added = "\n".join(_lines("+"))
    found = re.search(r"DOCK_GPIOS\[\d+\] = \{([^}]*)\}", added)
    assert found is not None
    assert tuple(int(n) for n in found.group(1).split(",")) == DOCK_GPIOS
    assert "ModeEnum::DIO" in added and "detachSignal" in added


def test_touch_build_defaults_are_the_guides_wire_positions():
    # Pressing Enter at each pin prompt must give the guide's wiring, and the
    # MCP2515's chip select is fixed at build time (review, 2026-12-18).
    from buspirate.boards.bitpirate_loom_guides import GUIDES
    from buspirate.boards.bitpirate_modes import DOCK_GPIOS

    added = "\n".join(l[1:] for l in PATCH.read_text().splitlines() if l.startswith("+"))
    env = added[added.index("[env:s3-devkit-touch]"):]
    flags = dict(re.findall(r"-D([A-Z0-9_]+_PIN)=(\d+)", env))
    gpio = {g.mode: {t: DOCK_GPIOS[int(io[2])] for io, t, _n in g.rows if io.startswith("IO")} for g in GUIDES}
    want = {
        "HDUART_PIN": gpio["HDUART"]["RX/TX"],
        "TWOWIRE_IO_PIN": gpio["2WIRE"]["DATA"], "TWOWIRE_CLK_PIN": gpio["2WIRE"]["CLK"],
        "TWOWIRE_RST_PIN": gpio["2WIRE"]["RST"],
        "THREEWIRE_CS_PIN": gpio["3WIRE"]["CS"], "THREEWIRE_SK_PIN": gpio["3WIRE"]["SK"],
        "THREEWIRE_DI_PIN": gpio["3WIRE"]["DI"], "THREEWIRE_DO_PIN": gpio["3WIRE"]["DO"],
        "IR_TX_PIN": gpio["INFRARED"]["IR LED"], "IR_RX_PIN": gpio["INFRARED"]["RX OUT"],
        "CAN_CS_PIN": gpio["CAN"]["CS"], "CAN_SCK_PIN": gpio["CAN"]["SCK"],
        "CAN_SI_PIN": gpio["CAN"]["SI"], "CAN_SO_PIN": gpio["CAN"]["SO"],
        "ETHERNET_CS_PIN": gpio["ETHERNET"]["CS"], "ETHERNET_CLK_PIN": gpio["ETHERNET"]["SCK"],
        "ETHERNET_MOSI_PIN": gpio["ETHERNET"]["SI"], "ETHERNET_MISO_PIN": gpio["ETHERNET"]["SO"],
        "ETHERNET_IRQ_PIN": gpio["ETHERNET"]["INT"],
        "SUBGHZ_CS_PIN": gpio["SUBGHZ"]["CS"], "SUBGHZ_SCK_PIN": gpio["SUBGHZ"]["SCK"],
        "SUBGHZ_SI_PIN": gpio["SUBGHZ"]["MOSI"], "SUBGHZ_SO_PIN": gpio["SUBGHZ"]["MISO"],
        "SUBGHZ_GDO_PIN": gpio["SUBGHZ"]["GDO0"],
        "LORA_SCK_PIN": gpio["LORA"]["SCK"], "LORA_MISO_PIN": gpio["LORA"]["MISO"],
        "LORA_MOSI_PIN": gpio["LORA"]["MOSI"], "LORA_CS_PIN": gpio["LORA"]["CS"],
        "LORA_RST_PIN": gpio["LORA"]["RST"], "LORA_BUSY_PIN": gpio["LORA"]["BUSY"],
        "LORA_DIO1_PIN": gpio["LORA"]["DIO1"],
        "UART_TX_PIN": 18, "UART_RX_PIN": 17,  # CELL uses the UART pins
    }
    assert {k: int(flags[k]) for k in want} == want
    jtag = re.search(r'-DJTAG_SCAN_PINS="\\"([0-9, ]+)\\""', env).group(1)
    assert [int(p) for p in jtag.split(",")] == list(DOCK_GPIOS)
