const express = require('express');
const mysql = require('mysql2');
const bodyParser = require('body-parser');
const session = require('express-session');

const app = express();

app.use(bodyParser.urlencoded({ extended: true }));

app.use(session({
  secret: 'secret-key',
  resave: false,
  saveUninitialized: true
}));

// ---------------- DB CONNECTION ----------------
const db = mysql.createConnection({
  host: 'localhost',
  user: 'root',
  password: 'nonunonu',
  database: 'movie_booking'
});

db.connect(err => {
  if (err) throw err;
  console.log("✅ Connected to MySQL");
});

// ---------------- LOGIN PAGE ----------------
app.get('/', (req, res) => {
  res.sendFile(__dirname + '/login.html');
});

// ---------------- SIGNUP ----------------
app.post('/signup', (req, res) => {

  const { username, password } = req.body;

  if (!username || !password) {
    return res.send("❌ Missing fields");
  }

  // 🔥 Password constraint
  const regex = /^(?=.*[A-Z])(?=.*\d)(?=.*[\W_]).{7,}$/;

  if (!regex.test(password)) {
    return res.send(`
      ❌ Password must contain:
      <br>- Minimum 7 characters
      <br>- 1 uppercase letter
      <br>- 1 number
      <br>- 1 special character
      <br><a href="/">Back</a>
    `);
  }

  db.query(
    'INSERT INTO Users (username, password) VALUES (?, ?)',
    [username, password],
    (err) => {

      if (err) {
        return res.send("❌ Username already exists <br><a href='/'>Back</a>");
      }

      res.send("✅ Signup successful <br><a href='/'>Login</a>");
    }
  );
});

// ---------------- LOGIN ----------------
app.post('/login', (req, res) => {

  const { username, password } = req.body;

  db.query(
    'SELECT * FROM Users WHERE username=? AND password=?',
    [username, password],
    (err, result) => {

      if (result.length === 0) {
        return res.send("❌ Invalid username or password");
      }

      req.session.user_id = result[0].user_id;
      req.session.username = result[0].username;

      res.redirect('/booking');
    }
  );
});

// ---------------- BOOKING PAGE ----------------
app.get('/booking', (req, res) => {

  if (!req.session.user_id) return res.redirect('/');

  db.query('SELECT * FROM Movies', (err, movies) => {

    let html = `<h2>Welcome ${req.session.username}</h2>
    <form action="/book" method="POST">`;

    html += `<label>Movie:</label><br><select name="movie_id">`;
    movies.forEach(m => {
      html += `<option value="${m.movie_id}">${m.title}</option>`;
    });
    html += `</select><br><br>`;

    html += `
    <label>Show:</label><br>
    <select name="show_id">
      <option value="1">Morning</option>
      <option value="2">Noon</option>
      <option value="3">Night</option>
    </select><br><br>

    <label>Tier:</label><br>
    <select name="tier_id">
      <option value="1">Silver</option>
      <option value="2">Gold</option>
      <option value="3">Platinum</option>
    </select><br><br>

    <label>Seats:</label><br>
    <input type="number" name="seats" required><br><br>

    <button>Book</button>
    </form>

    <br>
    <a href="/status">View Status</a> | 
    <a href="/logout">Logout</a>
    `;

    res.send(html);
  });
});

// ---------------- BOOKING LOGIC ----------------
app.post('/book', (req, res) => {

  const { movie_id, show_id, tier_id, seats } = req.body;
  const user_id = req.session.user_id;

  if (!user_id) return res.send("❌ Login first");

  if (!seats || seats <= 0) {
    return res.send("❌ Invalid seat number <br><a href='/booking'>Back</a>");
  }

  const showMap = {1:'Morning',2:'Noon',3:'Night'};
  const show_time = showMap[show_id];

  db.query(
    'SELECT show_id, total_seats FROM Shows WHERE movie_id=? AND show_time=?',
    [movie_id, show_time],
    (err, showResult) => {

      if (showResult.length === 0) {
        return res.send("❌ Show not found");
      }

      const show = showResult[0];

      db.query(
        'SELECT SUM(seats) AS booked FROM Bookings WHERE show_id=?',
        [show.show_id],
        (err, result) => {

          const booked = result[0].booked || 0;
          const available = show.total_seats - booked;

          if (available === 0) {
            return res.send("❌ Housefull <br><a href='/booking'>Back</a>");
          }

          if (seats > available) {
            return res.send(`❌ Only ${available} seats available`);
          }

          db.query(
            'SELECT price FROM Tiers WHERE tier_id=?',
            [tier_id],
            (err, tier) => {

              const total = tier[0].price * seats;

              db.query(
                'INSERT INTO Bookings (user_id, show_id, tier_id, seats, total_amount) VALUES (?, ?, ?, ?, ?)',
                [user_id, show.show_id, tier_id, seats, total],
                (err) => {

                  if (err) return res.send("❌ Booking failed");

                  res.send(`
                    ✅ Booking Confirmed<br>
                    Seats: ${seats}<br>
                    Remaining: ${available - seats}<br><br>
                    <a href="/status">View Status</a>
                  `);
                }
              );
            }
          );
        }
      );
    }
  );
});

// ---------------- STATUS ----------------
app.get('/status', (req, res) => {

  const user_id = req.session.user_id;
  if (!user_id) return res.redirect('/');

  db.query(`
    SELECT Bookings.booking_id, Movies.title, Shows.show_time,
           Bookings.seats, Bookings.total_amount
    FROM Bookings
    JOIN Shows ON Bookings.show_id = Shows.show_id
    JOIN Movies ON Shows.movie_id = Movies.movie_id
    WHERE Bookings.user_id = ?
  `, [user_id], (err, result) => {

    let html = `<h2>Your Bookings</h2>`;

    if (result.length === 0) {
      html += "No bookings yet";
    } else {
      result.forEach(r => {
        html += `
          <p>
          Movie: ${r.title}<br>
          Show: ${r.show_time}<br>
          Seats: ${r.seats}<br>
          Total: ₹${r.total_amount}
          </p>

          <form action="/cancel" method="POST">
            <input type="hidden" name="booking_id" value="${r.booking_id}">
            <button>Cancel</button>
          </form>

          <hr>
        `;
      });
    }

    html += `<br><a href="/booking">Back</a> | <a href="/logout">Logout</a>`;

    res.send(html);
  });
});

// ---------------- CANCEL ----------------
app.post('/cancel', (req, res) => {

  const { booking_id } = req.body;

  db.query(
    'DELETE FROM Bookings WHERE booking_id=?',
    [booking_id],
    () => res.redirect('/status')
  );
});

// ---------------- LOGOUT ----------------
app.get('/logout', (req, res) => {
  req.session.destroy();
  res.redirect('/');
});

// ---------------- SERVER ----------------
app.listen(3000, () => {
  console.log("🚀 Server running at: http://localhost:3000");
});