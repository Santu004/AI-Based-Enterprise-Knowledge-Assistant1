from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.core.resilience import map_upstream_exception
from app.core.security import verify_internal_key
from app.rag.pipeline import delete_document


router = APIRouter(dependencies=[Depends(verify_internal_key)])


@router.delete("/documents/{document_id}")
async def delete_document_route(
    document_id: str,
    company_id: str = Query(..., min_length=1),
):
    normalized_company_id = company_id.strip()
    if not normalized_company_id:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="company_id must not be blank",
        )

    try:
        return await delete_document(document_id, normalized_company_id)
    except Exception as error:
        raise map_upstream_exception(error, operation=f"delete document_id={document_id}") from error
