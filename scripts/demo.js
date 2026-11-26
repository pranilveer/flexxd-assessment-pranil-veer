const http = require("node:http");
const { createApp } = require("../src/app");

async function runDemo() {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  async function call(label, method, path, body) {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    console.log(`\n=== ${label} (${res.status}) ===`);
    console.log(JSON.stringify(data, null, 2));
    return { status: res.status, data };
  }

  try {
    await call("1. Initial user-1 state", "GET", "/users/user-1");

    const booked = await call("2. Create booking for user-1 at venue-1", "POST", "/bookings", {
      userId: "user-1",
      venueId: "venue-1",
    });

    await call("3. Redeem booking code", "POST", "/bookings/redeem", {
      redemptionCode: booked.data.redemptionCode,
    });

    await call("4. Attempt duplicate redemption (expected 409)", "POST", "/bookings/redeem", {
      redemptionCode: booked.data.redemptionCode,
    });

    await call("5. Attempt booking for user-2 with 0 credits (expected 409)", "POST", "/bookings", {
      userId: "user-2",
      venueId: "venue-1",
    });

    await call("6. Attempt booking for missing venue (expected 404)", "POST", "/bookings", {
      userId: "user-1",
      venueId: "venue-999",
    });

    await call("7. Final user-1 state", "GET", "/users/user-1");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

runDemo().catch((err) => {
  console.error(err);
  process.exit(1);
});
