# TypeScript Compiler Check

Temporarily removed one status key from the countByStatus return object to verify TypeScript's type checking.

# Compiler error:
C:\Users\HP\Desktop\Shiphub-capstone\shiphub-web> npx tsc -b   
src/lib/countByStatus.ts:5:9 - error TS2741: Property 'Delivered' is missing in type '{ Pending: number;Processing: number; Shipped: number; Cancelled: number; }' but required in type 'StatusCounts'.

5   const counts: StatusCounts = {
          ~~~~~~
Found 1 error in src/lib/countByStatus.ts:5


# Reflection

* TypeScript caught a missing status key in the StatusCounts object.

* TypeScript helps identify type-related mistakes during development.

* TypeScript cannot guarantee that the API will always return valid runtime data.

* Order counts are derived from the orders array so they stay synchronized with the latest order data.

* Keeping counts derived avoids maintaining duplicate state and prevents inconsistencies between orders and their summary counts.


# Build and TypeScript Verification

- **TypeScript check:** `npx tsc -b` – Passed with zero errors.
- **Production build:** `npm run build` – Successful.
- **Build tool:** Vite 8.3.5.
- **Git commit:** `36e283e` – Day3 assignment.
- **Git tag:** `day-3-assessment`.
**GITHUB URL**:https://github.com/Bhuvana123398/Shiphub-capstone.git

# Day 11 delivery note

## Keyboard and screen-reader check log
1. Tab moved from Customer name to Product, Delivery note, and Save order in visual form order.
2. Shift+Tab returned from Save order to Delivery note without skipping the textarea.
3. Submitting an over-limit note exposed the field error and marked Delivery note invalid.
4. Shift+Tab reached the error-summary link; Enter activated its `#delivery-note` target.
5. Try Again remained keyboard reachable, retained the note, and resubmitted with the same idempotency key.

## Reflection
I kept the label, hint, and error rendering in one FieldShell so the customer, product, and delivery note controls share the same accessible structure. TextAreaField only supplies the textarea behavior, while FieldShell owns the visible label and the IDs used by aria-describedby. The form validates the trimmed note, so leading and trailing spaces do not count toward the 200-character limit, and it waits until the first submission before showing validation messages. I also kept one idempotency key through a failed save and reused it on Try Again, which protects a retry from creating a duplicate order. The current REST API accepts customer and product but does not store delivery notes, so the Module 5 style fake API adapter validates the note and stores it in browser local storage while the REST API creates the order. One remaining weakness is that this simulated note is only available in the same browser profile; it is not shared with other support agents or devices until the backend adds a real note field.
