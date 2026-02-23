// const jwt = require("jsonwebtoken");
// const User = require("../models/user");
// const redisClient = require("../config/redis")

// const userMiddleware = async (req,res,next)=>{

//     try{
        
//         const {token} = req.cookies;
//         if(!token)
//             throw new Error("Token is not persent");

//         const payload = jwt.verify(token,process.env.JWT_KEY);

//         const {_id} = payload;

//         if(!_id){
//             throw new Error("Invalid token");
//         }

//         const result = await User.findById(_id);

//         if(!result){
//             throw new Error("User Doesn't Exist");
//         }

        

//         const IsBlocked = await redisClient.exists(`token:${token}`);

//         if(IsBlocked)
//             throw new Error("Invalid Token");

//         req.result = result;


//         next();
//     }
//     catch(err){
//         res.status(401).send("Error: "+ err.message)
//     }

// }


// module.exports = userMiddleware;

//--------------------------------------------------------

// const jwt = require("jsonwebtoken");
// const User = require("../models/user");

// const loginUser = async (req, res) => {
//   try {
//     const { email, password } = req.body;

//     // 1️⃣ Check user exists
//     const user = await User.findOne({ email });
//     if (!user) {
//       return res.status(400).json({ message: "Invalid Email or Password" });
//     }

//     // 2️⃣ Compare password (if using bcrypt)
//     const isMatch = await user.comparePassword(password);
//     if (!isMatch) {
//       return res.status(400).json({ message: "Invalid Email or Password" });
//     }

//     // 3️⃣ Generate JWT
//     const token = jwt.sign(
//       { _id: user._id },
//       process.env.JWT_KEY,
//       { expiresIn: "1d" }
//     );

//     // 4️⃣ Set Cookie (🔥 MOST IMPORTANT PART)
//     res.cookie("token", token, {
//       httpOnly: true,
//       secure: true,           // required for HTTPS
//       sameSite: "none",       // required for cross-site
//       maxAge: 24 * 60 * 60 * 1000,
//     });

//     res.status(200).json({
//       message: "Login Successful",
//       user,
//     });

//   } catch (err) {
//     res.status(500).json({ message: err.message });
//   }
// };

// module.exports = { loginUser };

//----------------------------------------------



const jwt = require("jsonwebtoken");
const User = require("../models/user");
const redisClient = require("../config/redis");

const userMiddleware = async (req, res, next) => {
  try {
    const { token } = req.cookies;

    if (!token) {
      return res.status(401).json({ message: "Token not present" });
    }

    const payload = jwt.verify(token, process.env.JWT_KEY);

    if (!payload._id) {
      return res.status(401).json({ message: "Invalid token" });
    }

    const user = await User.findById(payload._id);

    if (!user) {
      return res.status(401).json({ message: "User doesn't exist" });
    }

    const isBlocked = await redisClient.exists(`token:${token}`);

    if (isBlocked) {
      return res.status(401).json({ message: "Token blocked" });
    }

    req.result = user;
    next();

  } catch (err) {
    res.status(401).json({ message: "Unauthorized access" });
  }
};

module.exports = userMiddleware;