-- What the customer handed over, so a reprinted receipt still shows the change given
ALTER TABLE payments ADD COLUMN cash_received_c INTEGER;
