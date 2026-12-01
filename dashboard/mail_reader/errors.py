"""Public, secret-free business errors."""


class MailError(Exception):
    def __init__(self, code: str, message: str):
        self.code = code
        self.message = message
        super().__init__(message)

    def detail(self) -> dict:
        return {'code': self.code, 'message': self.message}
