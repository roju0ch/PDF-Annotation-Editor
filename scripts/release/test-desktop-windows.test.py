"""Deterministic checks for snapshot reads during the native window test."""

import errno
import importlib.util
import json
from pathlib import Path
import unittest
from unittest.mock import Mock, patch


spec = importlib.util.spec_from_file_location(
    "probe", Path(__file__).with_name("test-desktop-windows.py")
)
probe = importlib.util.module_from_spec(spec)
spec.loader.exec_module(probe)


class WindowReportTests(unittest.TestCase):
    def setUp(self):
        self.report = Mock(spec=Path)
        self.denied = PermissionError(errno.EACCES, "Permission denied", "window-state.json")

    @patch.object(probe.sys, "platform", "win32")
    @patch.object(probe.time, "sleep")
    def test_transient_windows_lock_returns_the_published_snapshot(self, sleep):
        self.report.read_text.side_effect = [self.denied, self.denied, '{"pid": 42}']
        self.assertEqual(probe.read_report(self.report), {"pid": 42})
        self.assertEqual(sleep.call_count, 2)

    @patch.object(probe.sys, "platform", "win32")
    @patch.object(probe.time, "sleep")
    def test_persistent_denial_surfaces_the_original_error(self, sleep):
        self.report.read_text.side_effect = self.denied
        with self.assertRaises(PermissionError) as failure:
            probe.read_report(self.report)
        self.assertIs(failure.exception, self.denied)
        self.assertEqual(sleep.call_count, 10)

    @patch.object(probe.sys, "platform", "linux")
    def test_other_platforms_fail_immediately(self):
        self.report.read_text.side_effect = self.denied
        with self.assertRaises(PermissionError):
            probe.read_report(self.report)
        self.report.read_text.assert_called_once()

    @patch.object(probe.sys, "platform", "win32")
    def test_invalid_json_is_left_to_the_callers_polling_policy(self):
        self.report.read_text.return_value = "{"
        with self.assertRaises(json.JSONDecodeError):
            probe.read_report(self.report)
        self.report.read_text.assert_called_once()


if __name__ == "__main__":
    unittest.main(verbosity=2)
