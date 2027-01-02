BEGIN;
CREATE TABLE drinks (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    price_cents INTEGER NOT NULL
);
CREATE TABLE orders (
    id INTEGER PRIMARY KEY,
    drink_id INTEGER NOT NULL REFERENCES drinks(id),
    quantity INTEGER NOT NULL,
    ordered_on TEXT NOT NULL
);
INSERT INTO drinks VALUES
    (1, 'Flat white', 350), (2, 'Cold brew', 400), (3, 'Espresso', 250),
    (4, 'Cappuccino', 350), (5, 'Mocha', 450);
INSERT INTO orders (drink_id, quantity, ordered_on) VALUES
    (1, 5, '2026-01-05'), (2, 3, '2026-01-05'), (3, 6, '2026-01-05'),
    (4, 4, '2026-01-05'), (1, 7, '2026-01-06'), (2, 5, '2026-01-06'),
    (3, 2, '2026-01-06'), (5, 3, '2026-01-06'), (1, 6, '2026-01-07'),
    (2, 4, '2026-01-07'), (3, 1, '2026-01-07'), (4, 2, '2026-01-07');
COMMIT;
