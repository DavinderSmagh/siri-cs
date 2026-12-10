"""Seed the local database with sample customers and orders."""

from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import select

from backend.database import SessionLocal, init_db
from backend.models import Customer, Order

CUSTOMERS = [
    ("Avery Morgan", "avery.morgan@example.test", "555-0101"),
    ("Jordan Lee", "jordan.lee@example.test", "555-0102"),
    ("Riley Patel", "riley.patel@example.test", "555-0103"),
    ("Casey Nguyen", "casey.nguyen@example.test", "555-0104"),
    ("Taylor Brooks", "taylor.brooks@example.test", "555-0105"),
]

ORDER_DATA = [
    ("ORD-1001", 0, "Everyday Backpack", "delivered", 25, 5, "64.00"),
    ("ORD-1002", 1, "Ceramic Travel Mug", "shipped", 3, 7, "28.50"),
    ("ORD-1003", 2, "Wireless Charging Stand", "processing", 1, 7, "42.00"),
    ("ORD-1004", 3, "Linen Throw Blanket", "returned", 20, 6, "79.00"),
    ("ORD-1005", 4, "Insulated Water Bottle", "cancelled", 12, None, "24.00"),
    ("ORD-1006", 0, "Desk Organizer", "shipped", 2, 6, "35.00"),
    ("ORD-1007", 1, "Soft Cotton Towel Set", "delivered", 18, 5, "48.00"),
    ("ORD-1008", 2, "Portable Bluetooth Speaker", "processing", 1, 7, "89.00"),
    ("ORD-1009", 3, "Ceramic Planter", "shipped", 4, 7, "31.50"),
    ("ORD-1010", 4, "Classic Baseball Cap", "returned", 30, 5, "26.00"),
    ("ORD-1011", 0, "Fleece Zip Hoodie", "processing", 0, 7, "72.00"),
    ("ORD-1012", 1, "Stainless Steel Lunch Box", "cancelled", 14, None, "39.00"),
    ("ORD-1013", 2, "Reading Lamp", "delivered", 22, 6, "55.00"),
    ("ORD-1014", 3, "Canvas Market Tote", "shipped", 5, 7, "19.00"),
    ("ORD-1015", 4, "Wireless Earbuds Case", "processing", 1, 7, "15.00"),
]


def seed() -> None:
    init_db()
    today = date.today()
    with SessionLocal() as db:
        customers: list[Customer] = []
        for name, email, phone in CUSTOMERS:
            customer = db.scalar(select(Customer).where(Customer.email == email))
            if customer is None:
                customer = Customer(name=name, email=email, phone=phone)
                db.add(customer)
                db.flush()
            customers.append(customer)

        for order_id, customer_index, product, status, age_days, delivery_days, amount in ORDER_DATA:
            if db.get(Order, order_id) is not None:
                continue
            order_date = today - timedelta(days=age_days)
            expected_delivery = (
                order_date + timedelta(days=delivery_days)
                if delivery_days is not None
                else None
            )
            db.add(
                Order(
                    id=order_id,
                    customer_id=customers[customer_index].id,
                    product_name=product,
                    status=status,
                    order_date=order_date,
                    expected_delivery=expected_delivery,
                    amount=Decimal(amount),
                )
            )
        db.commit()
        print(f"Seeded {len(CUSTOMERS)} customers and {len(ORDER_DATA)} sample orders.")


if __name__ == "__main__":
    seed()
