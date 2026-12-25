from typing import Annotated

from fastapi import Query, Response

from services.reports import ExportedFile

TzOffset = Annotated[int, Query(ge=-840, le=840, description="Minutes east of UTC")]
FILE_RESPONSES = {200: {"content": {"application/pdf": {}, "text/csv": {}}}}


def file_response(file: ExportedFile) -> Response:
    return Response(
        content=file.content,
        media_type=file.media_type,
        headers={"Content-Disposition": f'attachment; filename="{file.filename}"'},
    )
