This directory has the project `stockroom`. Read `README.md` first.

A user reports this problem:

> `node bin/stockroom.js stock data/sample.log --as-of 2026-03-02` shows the quantity 100 for bolt-m4. The log has a shipment of 30 on 2026-03-02, so the quantity must be 70. The README says that the events of the `--as-of` date count.

Find the cause in the code and correct it. The tests of the project pass now. They must also pass after your change.
