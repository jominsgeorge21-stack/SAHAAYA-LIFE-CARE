#!/usr/bin/env python
"""Django's command-line utility for administrative tasks for SAHAAYA."""
import os
import sys


def main():
    """Run administrative tasks."""
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "sahaaya_backend.settings")
    try:
        from django.core.management import execute_from_command_line
    except ImportError as exc:
        raise ImportError(
            "Couldn't import Django. Make sure the virtual environment is active "
            "and Django is installed."
        ) from exc
    execute_from_command_line(sys.argv)


if __name__ == "__main__":
    main()
