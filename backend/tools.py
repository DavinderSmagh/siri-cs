"""Support tools exposed to the language model."""

from datetime import date
from typing import Any

from sqlalchemy import func, select

from backend.database import SessionLocal
from backend.models import Customer, Order, Ticket

SUPPORT_TOOLS: list[dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "get_order_status",
            "description": "Look up one order by its order ID.",
            "parameters": {
                "type": "object",
                "properties": {
                    "order_id": {
                        "type": "string",
                        "description": "The order ID supplied by the customer.",
                    }
                },
                "required": ["order_id"],
                "additionalProperties": False,
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_customer_orders",
            "description": "Find a customer's orders using their account email address.",
            "parameters": {
                "type": "object",
                "properties": {
                    "email": {
                        "type": "string",
                        "description": "The email address used for the order.",
                    }
                },
                "required": ["email"],
                "additionalProperties": False,
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "create_support_ticket",
            "description": "Create a ticket when the customer asks for human support or needs follow-up.",
            "parameters": {
                "type": "object",
                "properties": {
                    "summary": {
                        "type": "string",
                        "description": "A concise summary of the customer's issue and requested help.",
                    }
                },
                "required": ["summary"],
                "additionalProperties": False,
            },
        },
    },
]


def _format_date(value: date | None) -> str | None:
    return value.isoformat() if value is not None else None


def get_order_status(order_id: str) -> dict[str, Any]:
    """Return the status and delivery estimate for one order."""
    normalized_id = order_id.strip().upper()
    with SessionLocal() as db:
        order = db.get(Order, normalized_id)
        if order is None:
            return {"found": False, "order_id": normalized_id}
        return {
            "found": True,
            "order_id": order.id,
            "product_name": order.product_name,
            "status": order.status,
            "expected_delivery": _format_date(order.expected_delivery),
        }


def get_customer_orders(email: str) -> dict[str, Any]:
    """Return a customer's orders matched by case-insensitive email."""
    normalized_email = email.strip().lower()
    with SessionLocal() as db:
        customer = db.scalar(
            select(Customer).where(func.lower(Customer.email) == normalized_email)
        )
        if customer is None:
            return {"found": False, "orders": []}

        orders = db.scalars(
            select(Order)
            .where(Order.customer_id == customer.id)
            .order_by(Order.order_date.desc(), Order.id)
        ).all()
        return {
            "found": True,
            "customer_name": customer.name,
            "orders": [
                {
                    "order_id": order.id,
                    "product_name": order.product_name,
                    "status": order.status,
                    "order_date": _format_date(order.order_date),
                    "expected_delivery": _format_date(order.expected_delivery),
                }
                for order in orders
            ],
        }


def create_support_ticket(summary: str) -> dict[str, Any]:
    """Create an open support ticket with a concise customer issue summary."""
    normalized_summary = summary.strip()
    if not normalized_summary:
        return {"created": False, "error": "A ticket summary is required."}
    if len(normalized_summary) > 2000:
        return {"created": False, "error": "The ticket summary is too long."}

    with SessionLocal() as db:
        ticket = Ticket(summary=normalized_summary, status="open")
        db.add(ticket)
        db.commit()
        return {"created": True, "ticket_id": ticket.id, "status": ticket.status}


TOOL_HANDLERS = {
    "get_order_status": get_order_status,
    "get_customer_orders": get_customer_orders,
    "create_support_ticket": create_support_ticket,
}
