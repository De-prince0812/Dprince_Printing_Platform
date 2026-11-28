
const normalizePhone = (phone) => {
  if (typeof phone !== "string") {
    throw new Error("Phone number must be a string");
  }

  // Remove spaces, hyphens and brackets.
  const cleanedPhone = phone.replace(/[\s()-]/g, "");

  let normalizedPhone;

  // Convert local Nigerian format: 08012345678
  if (/^0\d{10}$/.test(cleanedPhone)) {
    normalizedPhone = `+234${cleanedPhone.slice(1)}`;
  }

  // Accept international format: +2348012345678
  else if (/^\+234\d{10}$/.test(cleanedPhone)) {
    normalizedPhone = cleanedPhone;
  }

  // Also accept international format without +: 2348012345678
  else if (/^234\d{10}$/.test(cleanedPhone)) {
    normalizedPhone = `+${cleanedPhone}`;
  }

  else {
    throw new Error("Please enter a valid Nigerian phone number");
  }

  return normalizedPhone;
};

export default normalizePhone;
