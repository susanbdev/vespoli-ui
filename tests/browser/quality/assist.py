"""Linux AT-SPI client for the isolated account settings fixture."""

from gi.repository import Gio, GLib
import os
import sys
import time

if os.environ.get("GSETTINGS_BACKEND") != "memory" or os.environ.get("VUI_ASSIST_SESSION") != "isolated":
    raise RuntimeError("Run npm run test:assist in an isolated accessibility session")

session = Gio.bus_get_sync(Gio.BusType.SESSION, None)
if sys.argv[1] == "enable":
    for feature in ["IsEnabled", "ScreenReaderEnabled"]:
        session.call_sync("org.a11y.Bus", "/org/a11y/bus", "org.freedesktop.DBus.Properties", "Set",
                          GLib.Variant("(ssv)", ("org.a11y.Status", feature, GLib.Variant("b", True))),
                          None, 0, 3000, None)
    sys.exit(0)

address = session.call_sync("org.a11y.Bus", "/org/a11y/bus", "org.a11y.Bus",
                            "GetAddress", None, None, 0, 3000, None).unpack()[0]
flags = Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION
bus = Gio.DBusConnection.new_for_address_sync(address, flags, None, None)
access = "org.a11y.atspi.Accessible"
root = ("org.a11y.atspi.Registry", "/org/a11y/atspi/accessible/root")


def call(node, interface, method, args=None):
    return bus.call_sync(*node, interface, method, args, None, 0, 3000, None).unpack()[0]


def controls(node, depth=0, document=False):
    role = call(node, access, "GetRoleName")
    document = document or role == "document web"
    if document:
        name = call(node, "org.freedesktop.DBus.Properties", "Get",
                    GLib.Variant("(ss)", (access, "Name")))
        yield (role, name), node
    if depth < 20:
        for child in call(node, access, "GetChildren")[:64]:
            yield from controls(child, depth + 1, document)


def locate(targets):
    for _ in range(10):
        found = dict(controls(root))
        if all(target in found for target in targets):
            return found
        time.sleep(0.2)
    raise RuntimeError("Expected accessible names and roles did not reach AT-SPI")


if sys.argv[1] == "activate":
    consent = ("check box", "Share diagnostic telemetry")
    save = ("button", "Save changes")
    form = locate([("entry", "Email address"), consent, save, ("button", "Reset")])
    for control in [consent, save]:
        if not call(form[control], "org.a11y.atspi.Action", "DoAction", GLib.Variant("(i)", (0,))):
            raise RuntimeError("AT-SPI activation failed")
else:
    locate([("static", "Valid settings with diagnostic sharing enabled. Demo only.")])
