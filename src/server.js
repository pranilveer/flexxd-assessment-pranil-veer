const { createApp } = require("./app");

const PORT = Number(process.env.PORT) || 3000;
const app = createApp();

app.listen(PORT, () => {
  console.log(`Flexxd booking service listening on http://localhost:${PORT}`);
});
