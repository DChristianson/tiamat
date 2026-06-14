/**
 * Tiamat VCS Machine debugger
 */

NOTES = [
    '~',
    'a1',
    'b1',
    'c1',
    'd1',
    'e1',
    'f1',
    'g1',
    'a2',
    'b2',
    'c2',
    'd2',
    'e2',
    'f2',
    'g2',
    'a3',
    'b3',
    'c3',
    'd3',
    'e3',
    'f3',
    'g3',
    'a4',
    'b4',
    'c4',
    'd4',
    'e4',
    'f4',
    'g4',
    'a5',
    'b5',
    'c5',
    'd5',
    'e5',
    'f5',
    'g5',
]




TiamatParser = function() {

    "use strict";

    var self = this;

    const DOUBLEQUOTE = /^"$/;
    const WHITESPACE = /^\s+$/;
    const OPENCLOSE = /^[()<>\[\]]$/
    const COMMENT = /^;$/;

    this.parse = function(s) {
        var tokens = self.tokenize(s);
        const stack = [];   
        let subcycle = ['root', 0];
        let n = 0;
        for (const token of tokens) {
            switch (token) {
                case '[':
                case '<':
                    stack.push(subcycle)                    
                    subcycle = [token, 0];
                    n = n + 2;
                    break; 
                case ']':
                case '>':
                    subcycle[1] = n;
                    parent = stack.pop();
                    if (parent) {
                        parent = [...parent, ...subcycle];
                        subcycle = parent;
                    }
                    break;
                default:
                    subcycle.push(token)
                    n = n + 1;
                    break;
            }
        }
        while (stack.length > 0) {
            subcycle[1] = n;
            parent = stack.pop();
            if (parent) {
                parent.push(subcycle);
                subcycle = parent;
            }
        }
        return subcycle;
    };
    
    this.tokenize = function*(s) {
        var token = "";
        for (let i = 0; i < s.length; i++) {
            var c = s.slice(i, i+1);

            if (DOUBLEQUOTE.test(c)) {
                if (token.length > 0) {
                    yield token;
                    token = "";
                }
                for (i++; i < s.length; i++) {
                    c = s.charAt(i);
                    if ("\\" === c) {
                        i++;
                    } else if (DOUBLEQUOTE.test(c)) {
                        break;
                    }
                }

            } else if (OPENCLOSE.test(c)) {
                // separate out ( )
                if (token.length > 0) {
                    yield token;
                    token = "";
                }
                yield c;

            } else if (WHITESPACE.test(c)) {
                // remove whitespace
                if (token.length > 0) {
                    yield token;
                    token = "";
                }

            } else if (COMMENT.test(c)) {
                // consume comment to end of line
                if (token.length > 0) {
                    yield token;
                    token = "";
                }
                for (i++; i < s.length; i++) {
                    c = s.charAt(i);
                    if ("\n" === c) {
                        break;
                    }
                }

            } else {
                token += c;

            }
        }
        if (token.length > 0) {
            yield token;
            token = "";
        }
    };

};


TiamatRepl = function () {

    var self = this;

    /**
     * Get function expressions
     * @returns 
     * 
     */
    this._parseFunctionExpressions = function() {
        var exprs = {};
        var parser = new TiamatParser();
        let ide = document.getElementById("ide")
        let tabcontent = ide.getElementsByClassName("ide_content");
        for (let i  = 0; i < tabcontent.length; i++) {
            let name = tabcontent[i].id;
            let textContent = tabcontent[i].textContent;
            exprs[name] = parser.parse(textContent);
        }
        return exprs;
    }

}
function tiamatInit(stellerator) {
    return new TiamatRepl();
}