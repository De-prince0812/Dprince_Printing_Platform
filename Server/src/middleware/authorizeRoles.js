const authorizeRoles = (...allowedRoles) => {
  return (req, res, next) => {

    // Check if the user is authenticated and has a role
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized: Please log in to access this resource.",
      });
    }

    const hasAllowedRole = req.user.roles.some((role) => allowedRoles.includes(role));

    if (!hasAllowedRole) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: You do not have permission to access this resource.",
      });
    }
    next();
  };
};

export default authorizeRoles;