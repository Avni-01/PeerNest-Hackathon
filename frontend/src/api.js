import axios from "axios";

const api = axios.create({
  baseURL: "https://peernest-hackathon-1.onrender.com/api",
});

export default api;