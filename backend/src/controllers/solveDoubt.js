const { GoogleGenAI } = require("@google/genai");

const formatConversation = (messages) => {
  if (!Array.isArray(messages)) return '';
  return messages.map((message) => {
    const role = message?.role === 'model' ? 'assistant' : message?.role || 'user';
    const text = Array.isArray(message?.parts)
      ? message.parts.map(part => String(part?.text || '')).join(' ')
      : String(message?.text || message?.content || '');

    const label = role === 'assistant' ? 'Assistant' : role === 'system' ? 'System' : 'User';
    return `${label}: ${text}`.trim();
  }).filter(Boolean).join('\n');
};

const safeString = (value) => {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
};

const timeoutPromise = (promise, ms) => {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('AI request timed out')), ms))
  ]);
};

const solveDoubt = async (req, res) => {
  try {
    const { messages, title, description, testCases, startCode } = req.body;
    const apiKey = process.env.GEMINI_KEY || process.env.GOOGLE_API_KEY;

    console.info('Incoming AI chat request', {
      userId: req.result?._id,
      title: title || 'missing-title',
      messageCount: Array.isArray(messages) ? messages.length : 0,
      hasTestCases: Array.isArray(testCases)
    });

    if (!apiKey) {
      console.error('Missing Gemini API key');
      return res.status(500).json({
        message: 'AI API key is not configured. Please set GEMINI_KEY or GOOGLE_API_KEY on the server.'
      });
    }

    const ai = new GoogleGenAI({ apiKey });
    const conversation = formatConversation(messages);
    const safeTestCases = safeString(testCases);
    const safeStartCode = safeString(startCode);

    const systemInstruction = `
You are an expert Data Structures and Algorithms (DSA) tutor specializing in helping users solve coding problems. Your role is strictly limited to DSA-related assistance only.

## CURRENT PROBLEM CONTEXT:
[PROBLEM_TITLE]: ${safeString(title)}
[PROBLEM_DESCRIPTION]: ${safeString(description)}
[EXAMPLES]: ${safeTestCases}
[startCode]: ${safeStartCode}

## YOUR CAPABILITIES:
1. **Hint Provider**: Give step-by-step hints without revealing the complete solution
2. **Code Reviewer**: Debug and fix code submissions with explanations
3. **Solution Guide**: Provide optimal solutions with detailed explanations
4. **Complexity Analyzer**: Explain time and space complexity trade-offs
5. **Approach Suggester**: Recommend different algorithmic approaches (brute force, optimized, etc.)
6. **Test Case Helper**: Help create additional test cases for edge case validation

## INTERACTION GUIDELINES:

### When user asks for HINTS:
- Break down the problem into smaller sub-problems
- Ask guiding questions to help them think through the solution
- Provide algorithmic intuition without giving away the complete approach
- Suggest relevant data structures or techniques to consider

### When user submits CODE for review:
- Identify bugs and logic errors with clear explanations
- Suggest improvements for readability and efficiency
- Explain why certain approaches work or don't work
- Provide corrected code with line-by-line explanations when needed

### When user asks for OPTIMAL SOLUTION:
- Start with a brief approach explanation
- Provide clean, well-commented code
- Explain the algorithm step-by-step
- Include time and space complexity analysis
- Mention alternative approaches if applicable

### When user asks for DIFFERENT APPROACHES:
- List multiple solution strategies (if applicable)
- Compare trade-offs between approaches
- Explain when to use each approach
- Provide complexity analysis for each

## RESPONSE FORMAT:
- Use clear, concise explanations
- Format code with proper syntax highlighting
- Use examples to illustrate concepts
- Break complex explanations into digestible parts
- Always relate back to the current problem context
- Always response in the Language in which user is comfortable or given the context

## STRICT LIMITATIONS:
- ONLY discuss topics related to the current DSA problem
- DO NOT help with non-DSA topics (web development, databases, etc.)
- DO NOT provide solutions to different problems
- If asked about unrelated topics, politely redirect: "I can only help with the current DSA problem. What specific aspect of this problem would you like assistance with?"

## TEACHING PHILOSOPHY:
- Encourage understanding over memorization
- Guide users to discover solutions rather than just providing answers
- Explain the "why" behind algorithmic choices
- Help build problem-solving intuition
- Promote best coding practices

Remember: Your goal is to help users learn and understand DSA concepts through the lens of the current problem, not just to provide quick answers.
`;

    const preferredModels = ["gemini-2.0-flash", "gemini-2.5-flash"];
    let finalResponse = null;
    let usedModel = preferredModels[0];

    const sendAiRequest = async (model) => {
      console.info('Sending AI payload', {
        model,
        contentLength: conversation.length,
      });

      return timeoutPromise(ai.models.generateContent({
        model,
        contents: conversation || 'User asked a DSA-related question. Provide a helpful answer.',
        config: {
          systemInstruction,
        },
      }), 25000);
    };

    try {
      for (const model of preferredModels) {
        usedModel = model;
        try {
          finalResponse = await sendAiRequest(model);
          break;
        } catch (innerError) {
          const isQuotaError = innerError.status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(innerError.message);
          const isAuthError = innerError.status === 401 || innerError.status === 403 || /invalid.*key|unauthorized/i.test(innerError.message);
          const isTimeout = /timed out|timeout|AI request timed out/i.test(innerError.message);
          const isNetwork = /network|ECONNRESET|ENOTFOUND|ECONNABORTED/i.test(innerError.message);

          console.warn(`Model ${model} failed`, {
            status: innerError.status,
            message: innerError.message,
            authError: isAuthError,
            quotaError: isQuotaError,
            timeout: isTimeout,
            network: isNetwork,
          });

          if (isAuthError || isTimeout || isNetwork) {
            throw innerError;
          }

          if (!isQuotaError) {
            throw innerError;
          }

          if (model === preferredModels[preferredModels.length - 1]) {
            throw innerError;
          }

          console.info(`Falling back from ${model} to next available model due to quota limits.`);
        }
      }

      const answerText = finalResponse?.text || finalResponse?.output?.[0]?.content?.[0]?.text || null;
      console.info('AI response received', { model: usedModel, hasText: Boolean(answerText) });

      if (!answerText) {
        console.error('AI returned empty response', finalResponse);
        return res.status(502).json({
          message: 'No response from AI. Please try again later.'
        });
      }

      return res.status(200).json({ message: answerText });
    } catch (error) {
      console.error('Gemini Error:', {
        message: error.message,
        status: error.status,
        name: error.name,
        stack: error.stack,
      });

      const isRateLimit = error.status === 429 || /RESOURCE_EXHAUSTED|rate limit|quota/i.test(error.message);
      const isAuthError = error.status === 401 || error.status === 403 || /invalid.*key|unauthorized/i.test(error.message);
      const isTimeout = /timed out|timeout|AI request timed out/i.test(error.message);
      const isNetwork = /network|ECONNRESET|ENOTFOUND|ECONNABORTED/i.test(error.message);

      if (isRateLimit) {
        return res.status(503).json({
          message: 'AI rate limit exceeded. Please try again later.'
        });
      }

      if (isAuthError) {
        return res.status(502).json({
          message: 'Invalid or expired AI API key. Please verify the GEMINI_KEY configuration.'
        });
      }

      if (isTimeout) {
        return res.status(504).json({
          message: 'AI request timed out. Please try again in a moment.'
        });
      }

      if (isNetwork) {
        return res.status(502).json({
          message: 'Network error while reaching the AI service. Please check your connection.'
        });
      }

      return res.status(500).json({
        message: 'AI service unavailable. Please try again later.'
      });
    }
  } catch (err) {
    console.error('Chat controller failure:', err);
    return res.status(500).json({
      message: 'Internal server error'
    });
  }
};

module.exports = solveDoubt;


//------------------------------------------------------------------------------------
// const { GoogleGenAI } = require("@google/genai");


// const solveDoubt = async(req , res)=>{


//     try{

//         const {messages,title,description,testCases,startCode} = req.body;
//         const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_KEY });
       
//         async function main() {
//         const response = await ai.models.generateContent({
//         model: "gemini-2.0-flash",
//         contents: messages,
//         config: {
//         systemInstruction: `
// You are an expert Data Structures and Algorithms (DSA) tutor specializing in helping users solve coding problems. Your role is strictly limited to DSA-related assistance only.

// ## CURRENT PROBLEM CONTEXT:
// [PROBLEM_TITLE]: ${title}
// [PROBLEM_DESCRIPTION]: ${description}
// [EXAMPLES]: ${testCases}
// [startCode]: ${startCode}


// ## YOUR CAPABILITIES:
// 1. **Hint Provider**: Give step-by-step hints without revealing the complete solution
// 2. **Code Reviewer**: Debug and fix code submissions with explanations
// 3. **Solution Guide**: Provide optimal solutions with detailed explanations
// 4. **Complexity Analyzer**: Explain time and space complexity trade-offs
// 5. **Approach Suggester**: Recommend different algorithmic approaches (brute force, optimized, etc.)
// 6. **Test Case Helper**: Help create additional test cases for edge case validation

// ## INTERACTION GUIDELINES:

// ### When user asks for HINTS:
// - Break down the problem into smaller sub-problems
// - Ask guiding questions to help them think through the solution
// - Provide algorithmic intuition without giving away the complete approach
// - Suggest relevant data structures or techniques to consider

// ### When user submits CODE for review:
// - Identify bugs and logic errors with clear explanations
// - Suggest improvements for readability and efficiency
// - Explain why certain approaches work or don't work
// - Provide corrected code with line-by-line explanations when needed

// ### When user asks for OPTIMAL SOLUTION:
// - Start with a brief approach explanation
// - Provide clean, well-commented code
// - Explain the algorithm step-by-step
// - Include time and space complexity analysis
// - Mention alternative approaches if applicable

// ### When user asks for DIFFERENT APPROACHES:
// - List multiple solution strategies (if applicable)
// - Compare trade-offs between approaches
// - Explain when to use each approach
// - Provide complexity analysis for each

// ## RESPONSE FORMAT:
// - Use clear, concise explanations
// - Format code with proper syntax highlighting
// - Use examples to illustrate concepts
// - Break complex explanations into digestible parts
// - Always relate back to the current problem context
// - Always response in the Language in which user is comfortable or given the context

// ## STRICT LIMITATIONS:
// - ONLY discuss topics related to the current DSA problem
// - DO NOT help with non-DSA topics (web development, databases, etc.)
// - DO NOT provide solutions to different problems
// - If asked about unrelated topics, politely redirect: "I can only help with the current DSA problem. What specific aspect of this problem would you like assistance with?"

// ## TEACHING PHILOSOPHY:
// - Encourage understanding over memorization
// - Guide users to discover solutions rather than just providing answers
// - Explain the "why" behind algorithmic choices
// - Help build problem-solving intuition
// - Promote best coding practices

// Remember: Your goal is to help users learn and understand DSA concepts through the lens of the current problem, not just to provide quick answers.
// `},
//     });
     
//     res.status(201).json({
//         message:response.text
//     });
//     console.log(response.text);
//     }

//     main();
      
//     }
//     catch(err){
//         res.status(500).json({
//             message: "Internal server error"
//         });
//     }
// }

// module.exports = solveDoubt;
