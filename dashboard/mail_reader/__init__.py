"""Standalone local mail core; no automatic network activity on import."""
from .errors import MailError
from .service import MailService

__all__ = ['MailError', 'MailService']
