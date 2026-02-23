const Problem = require("../models/problem");

const updateProblem = async (req, res) => {
    try {
        const { id } = req.params;

        // Check if problem exists
        const existingProblem = await Problem.findById(id);
        if (!existingProblem) {
            return res.status(404).json({ message: "Problem not found" });
        }

        // Update problem
        const updatedProblem = await Problem.findByIdAndUpdate(
            id,
            { $set: req.body },
            {
                new: true,
                runValidators: true
            }
        );

        return res.status(200).json({
            message: "Problem updated successfully",
            problem: updatedProblem
        });

    } catch (error) {
        return res.status(500).json({
            message: "Server Error",
            error: error.message
        });
    }
};

module.exports = { updateProblem };