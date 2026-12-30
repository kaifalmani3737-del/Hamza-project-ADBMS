# GadgetHub — WT Project (HTML, CSS, JavaScript + SQL)

Frontend: **HTML + CSS + JavaScript** · Backend: **Node.js (Express)** · Database: **SQL (PostgreSQL)**.
Koi XAMPP / PHP ki zaroorat nahi — sirf **Node.js** aur **PostgreSQL** chahiye.

## Pehli baar: PostgreSQL install karein (sirf ek dafa)
1. https://www.postgresql.org/download/ se PostgreSQL install karein (pgAdmin saath hi aa jata hai).
2. Install ke dauran jo **password** aap `postgres` user ke liye rakhen, use yaad rakhein. Port `5432` rehne dein.
3. Folder `database/config.js` kholen aur `password` ki jagah apna password likh dein (default `postgres` hai).
   Agar aapne install ke waqt `postgres` hi password rakha tha to kuch badalne ki zaroorat nahi.

Database `gadgethub`, saare tables, admin account aur 26 products **server pehli dafa chalte hi khud bana leta hai**.

## Visual Studio / VS Code mein kaise chalayen
1. Node.js **LTS (18 ya naya)** install karein: https://nodejs.org
2. Folder `GadgetHub` ko Visual Studio Code mein kholen (File → Open Folder).
3. Terminal kholen (`Ctrl + ~`) aur ye likhen:

       npm install
       npm start

   Ya sirf **F5** dabayen (Run → "Run GadgetHub (F5)"). Windows par `start.bat` par double-click bhi kaafi hai.
4. Browser mein kholen: **http://localhost:3000**

> Note: `index.html` ko direct double-click se na kholen. Login, cart, orders aur database ke liye server chalna zaroori hai.

## Admin login
Navbar mein **Admin** par click karein (ya `http://localhost:3000/admin/login.html`).
- Email: `admin@gadgethub.com`
- Password: `admin123`

Admin Panel: dashboard (users / orders / products / sales), products add-edit-delete (image upload ke saath),
orders ka status change, users delete, aur database reset.

## Pages
**Store:** index, shop (search + filters + sort), product detail (specs + reviews), compare, wishlist, cart, checkout (Cash on Delivery), orders, login, signup.
**Admin:** login, dashboard, products, product-form, orders, users.

## Files
| File | Kaam |
|---|---|
| `server.js` | Backend API (auth, products, reviews, orders, admin) |
| `database/config.js` | PostgreSQL ka host / port / user / **password** |
| `database/schema.sql` | SQL tables (users, products, product_specs, orders, order_items, reviews) |
| `database/seed_products.sql` | 26 sample products + unki specs |
| `database/db.js` | Database connection, database/tables khud banana, default admin |
| `database/gadgethub_postgres.sql` | Poori database ek hi script mein, pgAdmin mein haath se chalane ke liye (optional) |
| `public/*.html`, `public/admin/*.html` | Saare pages |
| `public/assets/css/style.css` | Design |
| `public/assets/js/*.js` | `main.js` (header/footer/cart/wishlist/compare), page scripts, `admin-*.js` |
| `public/uploads/` | Admin ki upload ki hui product images |

## Data kahan save hota hai
- Users, products, orders, reviews → **PostgreSQL** (pgAdmin mein `gadgethub` database kholkar dekh sakte hain).
- Cart, wishlist, compare → browser mein (har visitor ka apna).

## Masla aaye to
- **"PostgreSQL chal nahi raha" (ECONNREFUSED):** Windows → Services → `postgresql-x64-xx` ko **Start** karein.
- **"password galat hai" (28P01):** `database/config.js` mein apna asli PostgreSQL password likhein.
- `npm install` fail ho: internet aur Node.js version check karein (`node -v`).
- "Port 3000 already in use": purana server band karein, ya `set PORT=3001 && node server.js`.
- Database dobara bilkul shuru se banana ho: Admin Panel → Dashboard → **Reset database**.
