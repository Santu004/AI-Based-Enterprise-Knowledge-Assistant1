from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, field_validator

from app.core.resilience import map_upstream_exception
from app.core.security import verify_internal_key
from app.rag.pipeline import answer_question


router = APIRouter(dependencies=[Depends(verify_internal_key)])


class QueryRequest(BaseModel):
    question: str = Field(..., min_length=1)
    company_id: str = Field(..., min_length=1)
    document_id: str | None = None
    chat_history: list[dict] = []

    @field_validator("company_id")
    @classmethod
    def validate_company_id(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("company_id must not be blank")
        return stripped


@router.post("/query")
async def query(request: QueryRequest):
    try:
        return await answer_question(
            question=request.question,
            company_id=request.company_id,
            document_id=request.document_id,
            chat_history=request.chat_history,
        )
    except Exception as error:
        raise map_upstream_exception(error, operation="query") from error
