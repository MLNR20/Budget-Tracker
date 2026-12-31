from uuid import UUID
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator


def _clean_name(value: str) -> str:
    value = value.strip()
    if not value:
        raise ValueError("Name can't be blank")
    return value


class CategoryCreate(BaseModel):
    name: str = Field(min_length=1, max_length=50)

    _clean_name = field_validator("name")(_clean_name)


class CategoryUpdate(CategoryCreate):
    pass


class CategoryOption(BaseModel):
    """A category in brief, for dropdowns."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str


class CategoryResponse(CategoryOption):
    user_id: UUID
    date_created: datetime
    date_updated: datetime
