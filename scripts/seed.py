"""Populate the configured HQMS database with deterministic synthetic visits."""

import argparse

from app.database import SessionLocal, init_db
from app.services.queue_service import utcnow
from app.synthetic import generate


def main() -> None:
    """Create the requested number of demo queue entries."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--count", type=int, default=300)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()
    if args.count < 0:
        parser.error("--count must be non-negative")
    init_db()
    with SessionLocal() as session:
        entries = generate(session, utcnow, args.count, seed=args.seed)
    print(f"Created {len(entries)} synthetic entries (seed={args.seed}).")


if __name__ == "__main__":
    main()
