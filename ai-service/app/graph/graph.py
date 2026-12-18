from langgraph.graph import StateGraph, START, END
from app.graph.state import RAGState
from app.graph.nodes import (
    retrieve_node,
    grade_documents_node,
    rewrite_query_node,
    generate_answer_node,
    build_sources_node,
    greeting_node,
    is_fallback_or_refusal,
    is_trivial_greeting,
    fallback_node,
)

from app.config.rag import MAX_REWRITE_ATTEMPTS

# Decide entry path before retrieval
def route_start(state: RAGState) -> str:
    """
    Bypass retrieval/LLM for trivial greetings, rewrite follow-ups with chat history
    before the first retrieval pass, and send standalone questions directly to retrieve.
    """
    if is_trivial_greeting(state.get("question", "")):
        return "greeting"

    chat_history = state.get("chat_history") or []
    has_history = any(
        isinstance(msg, dict) and str(msg.get("content", "")).strip()
        for msg in chat_history
    )
    return "rewrite" if has_history else "retrieve"


# Decide where to go after grading
def route_after_grading(state: RAGState) -> str:
    """
    Decide which node to visit next based on the
    is_relevant flag set by the grading node.
    """

    if state.get("is_relevant"):
        return "generate"
    
    # Rewrite only while post-retrieval retry attempts remain
    if state.get("rewrite_attempts", 0) < MAX_REWRITE_ATTEMPTS:
        return "rewrite"

    # Already reached maximum attempts
    return "fallback"


def route_after_generation(state: RAGState) -> str:
    """
    If generation returned a fallback refusal even though a keyword retry is still
    available, run one keyword-focused rewrite and re-retrieve before giving up.
    """
    documents = state.get("documents", [])
    answer = state.get("answer", "")
    if (
        state.get("rewrite_attempts", 0) < MAX_REWRITE_ATTEMPTS
        and is_fallback_or_refusal(answer, len(documents))
    ):
        return "rewrite"
    return "build_sources"

# Create Graph
builder = StateGraph(RAGState)

# Add Nodes
builder.add_node("greeting", greeting_node)
builder.add_node("retrieve", retrieve_node)
builder.add_node("grade", grade_documents_node)
builder.add_node("rewrite", rewrite_query_node)
builder.add_node("generate", generate_answer_node)
builder.add_node("build_sources", build_sources_node)
builder.add_node("fallback", fallback_node)

# Conditional Entry Routing (shortcut greetings; rewrite follow-ups before first retrieve)
builder.add_conditional_edges(
    START,
    route_start,
    {
        "greeting": "greeting",
        "rewrite": "rewrite",
        "retrieve": "retrieve",
    }
)

# Normal Edges
builder.add_edge("greeting", END)
builder.add_edge("retrieve", "grade")
builder.add_edge("rewrite", "retrieve")
builder.add_conditional_edges(
    "generate",
    route_after_generation,
    {
        "rewrite": "rewrite",
        "build_sources": "build_sources",
    }
)
builder.add_edge("build_sources", END)
builder.add_edge("fallback", END)

# Conditional routing after grading
builder.add_conditional_edges(
    "grade",
    route_after_grading,
    {
        "generate": "generate",
        "rewrite": "rewrite",
        "fallback": "fallback",
    }
)

#Compile the Graph
rag_graph = builder.compile()

'''
START
  ├── chat_history non-empty ──→ rewrite (conversational) ──┐
  └── chat_history empty ───────────────────────────────────┴──→ retrieve → grade
                                                                              │
      ┌── relevant ───────────────────────────────────────────────────────────┘
      │     ↓
      │  generate (cites [N], 1 citation-retry guard) → build_sources (cited only) → END
      │
      └── not relevant
            ├── rewrite_attempts < MAX_REWRITE_ATTEMPTS (1) → rewrite (keyword retry) → retrieve → grade
            └── rewrite_attempts >= MAX_REWRITE_ATTEMPTS    → fallback ([] sources) → END
'''