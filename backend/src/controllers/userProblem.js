const { getLanguageById, submitBatch, submitToken } = require("../utils/problemUtility");
const Problem = require("../models/problem");
const User = require("../models/user");
const Submission = require("../models/submission");
const SolutionVideo = require("../models/solutionVideo");


const prepareForJudge0 = (str) => {
    if (!str) return "";
    
    const cleaned = str.replace(/\\n/g, '\n').replace(/\\t/g, '\t');
    return Buffer.from(cleaned).toString('base64');
};

const createProblem = async (req, res) => {
    const { referenceSolution, visibleTestCases } = req.body;
    try {
        for (const { language, completeCode } of referenceSolution) {
            const languageId = getLanguageById(language);
            const submissions = visibleTestCases.map((testcase) => ({
                source_code: prepareForJudge0(completeCode),
                language_id: languageId,
                stdin: prepareForJudge0(testcase.input),
                expected_output: prepareForJudge0(testcase.output)
            }));

            const submitResult = await submitBatch(submissions);
            const resultToken = submitResult.map((value) => value.token);
            const testResult = await submitToken(resultToken);

            for (const test of testResult) {
                if (test.status_id !== 3) {
                    return res.status(400).json({
                        message: `Reference Solution failed: ${test.status.description}`,
                        error: test.compile_output || test.stderr
                    });
                }
            }
        }

        await Problem.create({
            ...req.body,
            problemCreator: req.result._id
        });

        res.status(201).send("Problem Saved Successfully");
    } catch (err) {
        res.status(400).send("Error: " + err.message);
    }
}

const updateProblem = async (req, res) => {
    const { id } = req.params;
    const { referenceSolution, visibleTestCases } = req.body;
    try {
        if (!id) return res.status(400).send("Missing ID Field");

        const DsaProblem = await Problem.findById(id);
        if (!DsaProblem) return res.status(404).send("ID is not present in server");

        if (referenceSolution && visibleTestCases) {
            for (const { language, completeCode } of referenceSolution) {
                const languageId = getLanguageById(language);
                const submissions = visibleTestCases.map((testcase) => ({
                    source_code: prepareForJudge0(completeCode),
                    language_id: languageId,
                    stdin: prepareForJudge0(testcase.input),
                    expected_output: prepareForJudge0(testcase.output)
                }));

                const submitResult = await submitBatch(submissions);
                const resultToken = submitResult.map((value) => value.token);
                const testResult = await submitToken(resultToken);

                for (const test of testResult) {
                    if (test.status_id !== 3) {
                        return res.status(400).json({
                            message: `Update failed: Solution incorrect (${test.status.description})`,
                            error: test.stderr || test.compile_output
                        });
                    }
                }
            }
        }

        const newProblem = await Problem.findByIdAndUpdate(id, { ...req.body }, { runValidators: true, new: true });
        res.status(200).send(newProblem);
    } catch (err) {
        res.status(500).send("Error: " + err.message);
    }
}

const deleteProblem = async (req, res) => {
    const { id } = req.params;
    try {
        if (!id) return res.status(400).send("ID is Missing");
        const deletedProblem = await Problem.findByIdAndDelete(id);
        if (!deletedProblem) return res.status(404).send("Problem is Missing");
        res.status(200).send("Successfully Deleted");
    } catch (err) {
        res.status(500).send("Error: " + err);
    }
}

const getProblemById = async (req, res) => {
    const { id } = req.params;
    try {
        if (!id) return res.status(400).send("ID is Missing");
        const getProblem = await Problem.findById(id).select('_id title description difficulty tags visibleTestCases startCode referenceSolution ');
        if (!getProblem) return res.status(404).send("Problem is Missing");

        const videos = await SolutionVideo.findOne({ problemId: id });
        if (videos) {
            const responseData = {
                ...getProblem.toObject(),
                secureUrl: videos.secureUrl,
                thumbnailUrl: videos.thumbnailUrl,
                duration: videos.duration,
            }
            return res.status(200).send(responseData);
        }
        res.status(200).send(getProblem);
    } catch (err) {
        res.status(500).send("Error: " + err);
    }
}

const getAllProblem = async (req, res) => {
    try {
        const getProblem = await Problem.find({}).select('_id title difficulty tags');
        if (getProblem.length == 0) return res.status(404).send("Problem is Missing");
        res.status(200).send(getProblem);
    } catch (err) {
        res.status(500).send("Error: " + err);
    }
}

const solvedAllProblembyUser = async (req, res) => {
    try {
        const userId = req.result._id;
        const user = await User.findById(userId).populate({
            path: "problemSolved",
            select: "_id title difficulty tags"
        });
        res.status(200).send(user.problemSolved);
    } catch (err) {
        res.status(500).send("Server Error");
    }
}

/**
 *  Prevented multiple responses and added array safety for frontend
 */
const submittedProblem = async (req, res) => {
    try {
        const userId = req.result._id;
        const problemId = req.params.pid;

        const ans = await Submission.find({ userId, problemId });

        
        if (ans.length === 0) {
            return res.status(200).json([]); 
        }

    
        return res.status(200).json(ans);
    } catch (err) {
        if (!res.headersSent) {
            return res.status(500).json({ error: "Internal Server Error" });
        }
    }
}

module.exports = { createProblem, updateProblem, deleteProblem, getProblemById, getAllProblem, solvedAllProblembyUser, submittedProblem };