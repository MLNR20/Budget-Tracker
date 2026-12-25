class ServiceError(Exception):
    """Base class for errors raised by the service layer (mapped to HTTP in main.py)."""

    def __init__(self, message: str, field: str | None = None):
        super().__init__(message)
        self.message = message
        self.field = field  # the request field at fault, so a form can show it beside its input


class NotFoundError(ServiceError):
    pass


class BusinessRuleError(ServiceError):
    """A request that is well-formed but breaks a rule, e.g. splitting more than the budget has."""


class AuthenticationError(ServiceError):
    """Bad credentials or an invalid/expired/revoked refresh token (HTTP 401)."""


class RateLimitError(ServiceError):
    """Too many attempts in a short time (HTTP 429)."""

    def __init__(self, retry_after: int):
        minutes = -(-retry_after // 60)
        super().__init__(f"Too many attempts. Try again in {minutes} minute{'s' if minutes != 1 else ''}.")
        self.retry_after = retry_after
