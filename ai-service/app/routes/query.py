from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.core.resilience import map_upstream_exception
from app.core.security import verify_internal_key
from app.rag.pipeline import answer_question


router = APIRouter(dependencies=[Depends(verify_internal_key)])


class QueryRequest(BaseModel):
    question: str = Field(..., min_length=1)
    document_id: str | None = None
    chat_history: list[dict] = []


@router.post("/query")
async def query(request: QueryRequest):
    try:
        return await answer_question(
            question=request.question,
            document_id=request.document_id,
            chat_history=request.chat_history,
        )
    except Exception as error:
        raise map_upstream_exception(error, operation="query") from error
