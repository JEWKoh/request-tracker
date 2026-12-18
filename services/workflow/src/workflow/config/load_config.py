from dataclasses import dataclass, field


@dataclass(frozen=True)
class Config:
    web_origin: str
    history_url: str
    # Tokens are left out of repr so a logged Config never shows them.
    history_to_workflow_token: str = field(repr=False)
    workflow_to_history_token: str = field(repr=False)
