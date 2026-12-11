from typing import Annotated

from fastapi import Query, Response

TzOffset = Annotated[int, Query(ge=-840, le=840, description="Minutes east of UTC")]


def pdf_response(filename: str, pdf: bytes) -> Response:
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
