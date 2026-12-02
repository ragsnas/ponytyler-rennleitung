import mqtt from "mqtt";
import { SimulatedBike } from "./race-simulation";

// Connect to your local Bun broker
const client = mqtt.connect("mqtt://localhost:3001", {
  clientId: "fake-producer",
});
const INTERVAL = 10; // milliseconds
const bikeWonTopic1 = "Bike/1/won";
const bikeWonTopic2 = "Bike/2/won";
const bikeWonTopic3 = "Bike/3/won";
const bikeResetTopic1 = "Bike/1/cmd";
const bikeResetTopic2 = "Bike/2/cmd";
const raceStateChange = "RaceStateChange";

client.on("connect", () => {
  console.log("✅ Connected to broker");

  let sequenzCounter = 0;
  let bike1 = new SimulatedBike();
  let bike2 = new SimulatedBike();
  let timestamp = 0;
  let fakeRaceInterval: ReturnType<typeof setTimeout> | undefined = undefined;
  let raceRunning = false;

  client.subscribe(
    [bikeResetTopic1, bikeResetTopic2,
      bikeWonTopic1, bikeWonTopic2, bikeWonTopic3,
      raceStateChange],
    (err) => {
      if (err) {
        console.error("❌ Failed to subscribe:", err);
      } else {
        console.log("📡 Subscribed to bike command/won topics");
      }
    },
  );

  client.on("message", (topic, payload) => {
    console.info('Received message:', topic, payload?.toString());
    if (topic === bikeResetTopic1 || topic === bikeResetTopic2) {
      // Start Fake Race
      console.log(`▶ Bike Reset!`);
      fakeRaceInterval = fakeRace();
      raceRunning = true;
    } else if (topic === raceStateChange && JSON.parse(payload.toString() || '{}')?.state === 'RACING') {
      console.log(`Race Starts!`);
      sendMessage(
        `Bike/1/cmd`,
        JSON.stringify({
          "reset" : true
        }));
      sendMessage(
        `Bike/2/cmd`,
        JSON.stringify({
          "reset" : true
        }));
    } else if (topic === bikeWonTopic1 || topic === bikeWonTopic2 || topic === bikeWonTopic3) {
      // Start Fake Race
      console.log(`🏁 Stopping fake race`);
      raceRunning = false;
      clearInterval(fakeRaceInterval);
    }
  });

  /** (Re)starts the fake race: both bikes start at 0 m and race at 50 to 80 km/h. */
  const fakeRace = () => {
    clearInterval(fakeRaceInterval);
    bike1 = new SimulatedBike();
    bike2 = new SimulatedBike();
    sequenzCounter = 0;
    const startTimestamp = new Date().getTime();
    let lastTick = startTimestamp;
    return setInterval(() => {
      if (raceRunning) {
        const now = new Date().getTime();
        timestamp = now - startTimestamp;
        bike1.advance(now - lastTick);
        bike2.advance(now - lastTick);
        lastTick = now;
        sequenzCounter++;
        sendBikeMessage("1", sequenzCounter, bike1.pulsecount, timestamp);
        sendBikeMessage("2", sequenzCounter, bike2.pulsecount, timestamp);
      }
    }, INTERVAL);
  };
});

function sendBikeMessage(bikeId: "1" | "2", sequenzCounter: number, pulseCounter: number, timestamp: number) {
  sendMessage(
    `Bike/${bikeId}`,
    JSON.stringify({
      "sequenz": sequenzCounter++,
      "pulsecount": pulseCounter,
      "timestamp": timestamp,
    }));
}

function sendMessage(topic: string, value: string) {
  client.publish(
    topic,
    value,
    { qos: 1 },
    (err) => {
      if (err) {
        console.error("❌ Failed to publish:", err);
      } else {
        console.log(`🚀 Message sent to ${topic}:`, value);
      }
    },
  );
}

client.on("error", (err) => {
  console.error("Connection error:", err);
});
