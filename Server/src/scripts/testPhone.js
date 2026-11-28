import normalizePhone from "../utils/normalizePhone.js";

const testNumbers = [
  "08012345678",
  "+2348012345678",
  "+234 801 234 5678",
  "2348012345678",
];

testNumbers.forEach((number) => {
  console.log(`${number} => ${normalizePhone(number)}`);
});