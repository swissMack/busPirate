"""Exception types raised by the Bus Pirate driver."""


class BusPirateError(Exception):
    """Base class for all driver errors."""


class ConnectionError(BusPirateError):
    """The serial port could not be opened or is not usable."""


class PortGoneError(ConnectionError):
    """The port stopped working mid-session: the board reset or was unplugged."""


class ModeError(BusPirateError):
    """The Bus Pirate would not enter or leave a mode."""


class HizFromScreenError(ModeError):
    """Someone tapped HiZ on the Bit Pirate's touch screen: its mode is gone."""

    def __init__(self, message: str = "Bit Pirate set to HiZ from its screen. Run the action again.") -> None:
        super().__init__(message)


class ProtocolError(BusPirateError):
    """The Bus Pirate returned an unexpected or truncated response."""


class NackError(BusPirateError):
    """A target device did not acknowledge (I2C)."""


class UnsupportedFeatureError(BusPirateError):
    """The connected hardware or firmware does not have this feature."""


class ExternalVoltageError(BusPirateError):
    """A rail could not be connected because the pin already carries a voltage."""


class GuiUnavailableError(BusPirateError):
    """The desktop window's GUI toolkit is missing, or would not start.

    Distinct from its siblings so the launcher can tell "there is no usable
    GUI here, fall back to the browser" apart from every other failure.
    """
