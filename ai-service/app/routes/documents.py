from fastapi import APIRouter, Depends

from app.core.resilience import map_upstream_exception
from app.core.security import verify_internal_key
from app.rag.pipeline import delete_document


router = APIRouter(dependencies=[Depends(verify_internal_key)])


@router.delete("/documents/{document_id}")
async def delete_document_route(document_id: str):
    try:
        return await delete_document(document_id)
    except Exception as error:
        raise map_upstream_exception(error, operation=f"delete document_id={document_id}") from error
