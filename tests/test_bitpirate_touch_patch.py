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
