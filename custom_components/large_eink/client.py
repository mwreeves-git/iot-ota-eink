"""HTTP client for the Large E-Ink add-on."""

from __future__ import annotations

import aiohttp


class DisplayApiError(Exception):
    """Raised when the add-on returns an error or invalid response."""


class DisplayClient:
    """Communicate with one display endpoint."""

    def __init__(
        self,
        server_url: str,
        display_id: str,
        token: str,
        session: aiohttp.ClientSession,
    ) -> None:
        self._base_url = f"{server_url.rstrip('/')}/v1/displays/{display_id}"
        self._token = token
        self._session = session

    async def _request(
        self, method: str, path: str, payload: dict | None = None
    ) -> dict:
        try:
            async with self._session.request(
                method,
                f"{self._base_url}/{path}",
                headers={"X-Display-Token": self._token},
                json=payload,
                timeout=aiohttp.ClientTimeout(total=10),
            ) as response:
                if not response.ok:
                    raise DisplayApiError(
                        f"Add-on returned HTTP {response.status} for {path}"
                    )
                try:
                    result = await response.json()
                except (ValueError, aiohttp.ContentTypeError) as err:
                    raise DisplayApiError(
                        f"Add-on returned invalid JSON for {path}"
                    ) from err
                if not isinstance(result, dict):
                    raise DisplayApiError(
                        f"Add-on returned an invalid response for {path}"
                    )
                return result
        except (aiohttp.ClientError, TimeoutError) as err:
            raise DisplayApiError(
                f"Could not reach the Large E-Ink add-on: {err}"
            ) from err

    async def get_status(self) -> dict:
        """Return the latest version and board acknowledgement status."""
        return await self._request("GET", "status")

    async def update_content(self, patch: dict) -> None:
        """Update the content settings for this display."""
        await self._request("PATCH", "config", patch)

    async def set_firmware_pending(self, pending: bool) -> None:
        """Queue or cancel the staged firmware for this display."""
        await self._request("POST" if pending else "DELETE", "firmware")
